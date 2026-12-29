# Melhorias futuras

> **Criado em:** 21/12/2026, a partir da revisão de arquitetura feita na retomada do projeto.
> **Estado geral:** nada implementado. Este documento é o plano.
> **Como usar:** cada mudança tem um estado. A que estiver detalhada é a próxima a ser
> feita; as outras ficam em resumo até chegar a vez delas.

Documentos relacionados:

- `docs/abcurves.md`: pesquisa do gerador de movimento de mouse (item 7).
- `docs/humanized-input.md`: plano antigo de input humanizado (jun/2026). Parte dele foi
  revista; ver "Pontos em aberto" no `abcurves.md`.

---

## Princípios do projeto

São o critério para julgar qualquer mudança daqui.

1. **Sensor pelo DOM, atuador pelo sistema operacional.** A extensão só lê a página. O
   clique vem do mouse real do sistema.
2. **Nada é injetado no navegador ou no cliente.** Nenhum nó, nenhum script no mundo da
   página, nenhum hook.
3. **O mínimo possível de visão computacional.**
4. **Evolução aos poucos, em ambiente controlado.** Cada mudança entra sozinha e é
   observada antes da seguinte.

---

## Visão geral

| # | Mudança | Estado | Depende de |
|---|---|---|---|
| 1 | Fechar a malha | **Detalhada abaixo. Primeira alteração.** | — |
| 2 | Um processo só | Resumo | Faz sentido junto do passo 4 do item 1 |
| 3 | Batalha pelo Full Auto do jogo | Resumo | 1 |
| 4 | Posição dos botões pelo DOM | Resumo | 1 |
| 5 | Transporte sem porta local | Resumo | Independente |
| 6 | Ritmo de sessão | Resumo | 1 |
| 7 | Mouse (ABCurves) | Pesquisa em `docs/abcurves.md` | 2 e 4, e o experimento |

Pendências do README e onde caem:

| Pendência do README | Coberta por |
|---|---|
| Detecção de CAPTCHA com alerta | Item 1 (popup desconhecido pausa e avisa) |
| Auto Attack antes da batalha | Item 3 |
| Seleção de time | Fica mais simples depois do item 4 |
| Lógica de skills e itens | Fica mais simples depois do item 4 |

---

## 1. Fechar a malha (primeira alteração)

Malha aberta é agir e presumir que deu certo. Malha fechada é agir e conferir. Hoje a
FSM presume em todos os passos.

### 1.1 Como é hoje

A FSM recebe seis strings da extensão. Cada uma diz só "algo mudou":

| String | Origem em `extension/content.js` | Efeito no Python |
|---|---|---|
| `none` | O `display` do `.contents` mudou (linhas 19-40) | Render PENDING |
| `block` | 1000 ms sem nova mudança de `display` (linhas 28-31) | Render RENDERED |
| `display-on` | Classe do `.btn-attack-start` (linhas 51-86) | Combate STOPPED |
| `display-off` | Classe do `.btn-attack-start` | Combate STARTED |
| `end-battle` | `.prt-command-end` ficou visível (linhas 88-101) | Combate ENDED |
| `content-result` | Botão OK do resultado existe (linhas 119-139) | Resultado AVAILABLE |

Uma run, passo a passo, com o que a FSM presume:

1. **Supporter** (`services/states/supporter_state.py`). Manda navegar para a URL, espera
   "renderizou", dorme e clica no OK. Presume que a página que renderizou é a do
   supporter e que o clique iniciou a batalha. Devolve `RAID` sem conferir (linha 33).
2. **Raid** (`services/states/raid_state.py`, linhas 17-32). Espera `display-on`, dorme e
   clica em atacar. Presume que o ataque foi registrado e que o `display-on` é de um
   turno novo.
3. **Fim da batalha.** Ao receber `end-battle`, clica em "next" e presume que foi para o
   resultado.
4. **Result** (`services/states/result_state.py`). Soma 1 no contador (linha 15) antes de
   ver o resultado (linha 17).

Quando uma presunção falha, há dois desfechos:

- A FSM fica presa para sempre numa espera, porque nenhuma espera tem prazo.
- Ou clica às cegas, porque `util/move.py` clica no melhor palpite sem checar a
  precisão (o `return` da linha 50 sai antes do teste da linha 52).

E se uma das seis strings se perde, nada corrige o quadro. Isso acontece de fato no
primeiro evento de cada conexão: `extension/worker.js` (linhas 90-106) chama `connect()`
e `send()` no mesmo instante, com o socket ainda conectando.

Dois defeitos de tempo que nascem desse modelo:

- **Evento novo apagado.** `wait_for_render_status` (`models/gbf_manager.py`, linhas
  58-67) grava PENDING por cima do status antes de esperar. Se o `block` chegar antes de
  a FSM entrar na espera, o aviso é apagado e ela espera para sempre. Só não acontece
  hoje porque o `block` nunca chega em menos de 1000 ms.
- **Evento velho reaproveitado.** No laço do raid a espera não zera nada. Depois do
  clique em atacar, se o `display-off` ainda não chegou, o status continua STOPPED do
  turno anterior e a espera retorna na hora. A folga é a pausa de 0,1 s que o pyautogui
  faz depois de cada chamada. Sintoma no log: "Wait for Combat Status" seguido direto de
  "[DELAY]", sem um "Set Combat Status: STARTED" entre eles.

### 1.2 A proposta

#### a) A extensão manda o estado inteiro, não a mudança

```json
{
  "seq": 4812,
  "route": "#raid_multi/123456789",
  "loading": false,
  "attack": "ready",
  "battle_ended": false,
  "result_ok": false,
  "popup": null
}
```

| Campo | De onde vem | Já é lido hoje? |
|---|---|---|
| `seq` | Contador da própria extensão, sobe a cada retrato | Novo |
| `route` | `location.hash` | Novo |
| `loading` | `display` do `.contents`, com o debounce atual | Sim |
| `attack` | Classe do `.btn-attack-start`: `ready`, `busy` ou `absent` | Sim |
| `battle_ended` | `.prt-command-end` visível | Sim |
| `result_ok` | Botão OK do resultado presente | Sim |
| `popup` | Teste genérico de "há popup visível", com as classes dele | Novo |

Quando o retrato é enviado:

- A cada mudança relevante.
- A cada 5 s, no lugar do `keepalive` de hoje.
- Ao conectar ou reconectar.

Continua sendo só leitura. Nada é injetado na página.

Por que isso resolve a perda de eventos: qualquer retrato sozinho basta para saber onde
o jogo está. Perder um não importa, porque o próximo traz tudo.

Achado no roteador do jogo (versão 1797852322, lida em 21/12/2026): as rotas carregam o
id da batalha. Existem `raid/:raid_id`, `raid_multi/:raid_id`, `result/:raid_id` e
`result_multi/:raid_id`. Com isso a FSM consegue conferir que o resultado é da batalha
que ela iniciou. Existem também `result/empty/:raid_id` e `result_multi/empty/:raid_id`,
um caso que a FSM de hoje não distingue.

#### b) Cada passo vira pré-condição, ação e pós-condição com prazo

Uma única primitiva substitui os quatro `wait_for_*`:

> Espere até o retrato satisfazer esta condição, com `seq` maior que N, por no máximo T
> segundos.

Exigir `seq` maior que o do momento da ação elimina os dois defeitos de tempo: um
retrato antigo nunca é confundido com notícia nova, e nada precisa ser zerado.

**Supporter**

- Pré: rota do supporter, sem carregamento, sem popup.
- Ação: clicar OK.
- Pós, em até 15 s: a rota vira `#raid…`.

**Raid, com Full Auto (item 3)**

- Pré: rota `#raid…/<id>` e ataque pronto.
- Ação: ligar o Full Auto uma vez.
- Pós, em 5 s: o ataque vira ocupado.
- Depois: esperar a rota `#result…/<mesmo id>`, com prazo igual à duração máxima
  plausível da batalha.

**Raid, sem Full Auto (como é hoje, turno a turno)**

- Pré: ataque pronto, num retrato com `seq` maior que o do último clique.
- Ação: clicar em atacar.
- Pós, em 5 s: o ataque vira ocupado.
- Repetir até `battle_ended` ou a rota virar `#result…`.

**Result**

- Pré: rota de resultado com o mesmo id da batalha.
- Só aqui a run é contada.

Os prazos acima (15 s, 5 s) são valores iniciais. Devem ser calibrados com o arquivo de
retratos do passo 1 da migração.

#### c) Recuperação e pausa

Quando a pós-condição não se cumpre no prazo, a FSM lê o retrato atual e decide:

| O que o retrato mostra | O que a FSM faz |
|---|---|
| Rota conhecida | Entra no estado correspondente |
| Rota `…/empty/…` | Registra a raid como perdida e segue para a próxima |
| Popup fora da lista conhecida | PAUSADO: não clica em mais nada e avisa |
| Terceira recuperação seguida | PAUSADO e avisa |
| Nenhum retrato há 15 s | A extensão caiu: PAUSADO e avisa |

Consequências:

- O bot pode começar de qualquer tela. O clique em "home" do `StartState`
  (`services/states/start_state.py`, linha 15) deixa de ser necessário.
- O captcha cai no caminho do popup desconhecido, sem precisar conhecer o DOM dele
  antes. O bot para e chama a pessoa.
- Sair do PAUSADO é automático: quando o retrato volta a mostrar um estado conhecido, a
  FSM retoma.

### 1.3 O mesmo erro nos dois modelos

Depois do OK do supporter aparece um popup de AP.

- **Hoje:** o `SupporterState` devolve `RAID`. O `RaidState` espera `display-on` para
  sempre. O log só mostra "Wait for Combat Status".
- **Malha fechada:** a rota não vira `#raid…` em 15 s e o retrato mostra um popup fora da
  lista. O bot para, grava o retrato e avisa.

### 1.4 Migração em quatro passos

Cada passo entra sozinho e pode ser observado antes do seguinte.

1. **Retrato em paralelo.** A extensão passa a mandar o retrato além das seis strings. O
   Python só grava em arquivo (um JSON por linha). O comportamento do bot não muda.
   Resultado: a lista real de rotas e popups que aparecem numa sessão.
2. **Prazos e PAUSADO.** Entram os timeouts e o estado PAUSADO, decididos pelo retrato. A
   FSM continua andando pelas strings.
3. **Estados em pré/ação/pós.** Um por vez, começando pelo supporter.
4. **Limpeza.** Saem as seis strings e o `StatusManager`. É o ponto natural para o item 2.

O arquivo de retratos do passo 1 tem um segundo uso: reexecutar sessões gravadas contra a
FSM com um atuador falso, para testar sem abrir o jogo.

### 1.5 Arquivos afetados

| Arquivo | Mudança |
|---|---|
| `extension/content.js` | Os quatro observadores viram um construtor de retrato, com um observador e o evento `hashchange` |
| `extension/worker.js` | Repassa JSON; só envia com o socket aberto; reconecta; fixa a aba |
| `gbf_automata/models/message.py` | Modelo do retrato |
| `gbf_automata/server/gbf_websocket.py` | Recebe o retrato e publica o mais recente |
| `gbf_automata/services/fsm.py` | Primitiva de espera; estados de recuperação e de pausa |
| `gbf_automata/services/states/*.py` | Reescritos em pré/ação/pós |
| `gbf_automata/models/gbf_manager.py` | Removido no passo 4 |
| `gbf_automata/enums/game_states.py` | Novos estados; saem `QUEST` e `MY_PAGE`, que não são usados |

### 1.6 Custos e riscos

- **Pausas no começo.** O bot vai pausar bastante até a lista de popups conhecidos
  crescer. Em ambiente controlado isso é o desejado: cada pausa mostra um caso novo.
- **`content.js` maior.** Mais lógica do lado da extensão.
- **`loading` continua heurístico.** Segue sendo "1000 ms sem mudança de `display`".
- **Seletores.** O retrato depende das classes do jogo, como o `content.js` já depende
  hoje.

### 1.7 Pontos em aberto

- Qual é o seletor genérico de "popup visível". Só o popup de resultado é conhecido
  (`.cnt-result #pop .pop-usual`).
- Qual é a rota exata da tela de supporter. Não foi conferida no roteador.
- Canal do aviso de pausa. O README fala em Discord ou notificação do navegador.
- Os valores dos prazos.
- Se o passo do raid entra já com Full Auto (item 3) ou turno a turno.

### 1.8 Critério de pronto

- Nenhuma espera sem prazo no código.
- Nenhuma transição de estado sem um retrato que a confirme.
- Um popup inesperado, provocado de propósito, leva a PAUSADO em vez de travar ou clicar.
- O bot iniciado no meio de uma batalha se localiza sozinho.
- Uma sessão gravada pode ser reexecutada contra a FSM sem o jogo.

---

## 2. Um processo só

**Hoje:** três processos (`gbf_automata/__main__.py`): o servidor WebSocket em asyncio, a
FSM, e o processo que o `GBFManager().start()` cria para hospedar o `StatusManager`. Cada
`set_`, `get_` e `wait_` é uma chamada remota.

**Por que foi feito assim:** rede no event loop por ser só espera; FSM em processo
separado por causa do custo de CPU da visão computacional. O raciocínio é a regra certa
em geral.

**O que a medição mostrou** (21/12/2026, desktop virtual de 6400x2160, template de
121x35, Python 3.14.3 e OpenCV 4.13.0, imagem de ruído, sem o `grab` do mss):

| Cenário | Atraso do event loop (mediana) |
|---|---|
| Loop ocioso | 10,6 ms |
| Visão chamada direto no loop | 659 ms |
| Visão via `asyncio.to_thread` | 10,6 ms |

O OpenCV solta o GIL durante a chamada, então uma thread já dá paralelismo real para
essa carga. Uma rodada de visão custa 240 ms porque varre o desktop inteiro.

**Proposta:** um processo, asyncio, com o atuador (captura, clique, sleep) em
`asyncio.to_thread`. O `StatusManager`, o `GBFManager`, a `Queue` e o `process.terminate()`
saem.

**Se um dia a visão precisar mesmo de outro processo:** mandar o trabalho, não o estado.
Uma função pura "captura + template → coordenadas" num `ProcessPoolExecutor`, com a FSM
junto da rede.

---

## 3. Batalha pelo Full Auto do jogo

Em vez de clicar em atacar a cada turno, ligar o Full Auto do próprio jogo uma vez por
batalha e esperar o fim.

- Some o laço de turnos da FSM, e com ele a corrida do ataque duplo.
- Some o input mais repetitivo que o bot gera.
- Cobre a pendência "Auto Attack antes da batalha" do README.

A decidir: como o Full Auto é ligado (clique no botão a cada batalha, ou uma
configuração do jogo que o mantém entre batalhas).

---

## 4. Posição dos botões pelo DOM

**Hoje:** `util/move.py` captura o desktop inteiro e procura o template. São 11 templates
presos a um zoom, um DPI e um tamanho de janela, o que explica as exigências de
configuração do README.

**Proposta:** o `content.js` já tem o elemento na mão. `getBoundingClientRect()` devolve
o retângulo na viewport e entra no retrato do item 1.

- `document.elementFromPoint()` no centro do botão diz se há algo cobrindo.
- Skills, poções e seleção de time viram "ache o seletor e clique no retângulo".

**A parte difícil é converter viewport em tela.** Caminho exato: todo evento de mouse
carrega `clientX/Y` (viewport) e `screenX/Y` (tela). Um listener passivo no content
script calcula a diferença a cada movimento ou clique, e de quebra confirma em qual
elemento o clique caiu. Ressalva não testada: com dois monitores em escalas diferentes,
as coordenadas do Chrome e as do pyautogui podem não bater; a saída é calibrar mandando o
cursor a dois pontos e lendo o que a página reporta.

**Passo intermediário barato:** religar a calibração que já existe. `calibrate()` era
chamado no `StartState` desde o commit `67d9b18` (21/02/2025) e saiu no `0e89098`
(05/03/2025). Desde o `019f866` (11/03/2025), `util/calibration.py` importa
`gbf_automata.models.data`, que foi renomeado para `util/images.py`. Capturar só a região
do jogo já reduz os 240 ms por clique na proporção da área.

---

## 5. Transporte sem porta local

**Hoje:** servidor WebSocket em `ws://localhost:12000`, que aceita qualquer origem. A
porta está no `settings.toml` de um repositório público.

**Proposta:** Native Messaging do Chrome. A extensão troca JSON com um programa local por
stdin/stdout, e o manifesto do host lista quais extensões podem conectar.

- Não existe porta.
- Uma porta nativa aberta mantém o service worker vivo; o `keepalive` sai.
- A dependência `websockets` sai.

Custos: um manifesto do host e uma chave em HKCU; o id da extensão precisa ficar fixo
(campo `key` no manifest); nada além do protocolo pode escrever no stdout; quem inicia o
Python passa a ser o Chrome. Para manter o `python -m gbf_automata` no terminal, o host
pode ser um repasse pequeno entre stdio e um named pipe.

**Paliativo enquanto isso:** validar o cabeçalho `Origin` no servidor WebSocket e tirar a
porta do repositório.

---

## 6. Ritmo de sessão

**Hoje:** `util/delay.py` dá um atraso uniforme de 1 a 2,5 s, igual em todo contexto. As
runs são coladas uma na outra, sempre no mesmo número, sem pausa.

**Proposta:** tirar os `random_delay()` espalhados pelos estados e criar um componente
único, a quem a FSM pergunta "quanto espero agora?" e "paro, pauso ou sigo?". Ele decide
em quatro escalas: reação por ação, hesitações por run, duração e pausas da sessão, e
teto por dia.

Regra que veio do vídeo: o atraso conta a partir do que já está visível na tela, não do
evento do DOM. O sensor sabe que o botão está pronto antes de a animação terminar.

Limite: o único parâmetro que reduz exposição de verdade é o teto de uso.

---

## 7. Mouse

Ver `docs/abcurves.md`. Resumo: o modo utilizável por um bot autônomo é o Continuous, que
não foi coberto pelo estudo de detecção do projeto. Há um experimento proposto e não
executado. Depende do atuador em thread (item 2) e de conhecer o retângulo do botão
(item 4).

---

## Correções pontuais

Independentes da arquitetura. Várias somem com os itens acima.

| Onde | Problema | Some com |
|---|---|---|
| `util/move.py:20-55` | Clica sem checar a precisão; o `return` sai antes do teste | — |
| `util/move.py` | Captura `monitors[0]` e não soma o offset do monitor | 4 |
| `models/gbf_manager.py:58-67` | Espera zera o status e pode apagar evento novo | 1 e 2 |
| `services/states/raid_state.py:17-32` | Status velho reaproveitado no laço | 1 ou 3 |
| `services/states/result_state.py:15` | Conta a run antes de ver o resultado | 1 |
| `services/fsm.py:62-64` | Qualquer exceção derruba o bot inteiro | 1 |
| `extension/worker.js:90-106` | Envia com o socket ainda conectando | 1 ou 5 |
| `extension/worker.js` | Sem reconexão; `tabs.update` não fixa a aba | 1 |
| `extension/manifest.json` | Permissões sem uso (`scripting`, `contextMenus`, `background`, `offscreen`, `activeTab`) | — |
| Protocolo | Strings num sentido, JSON no outro | 1 |
| `images_path.json` | Caminhos relativos ao diretório atual | 4 |
| `extension/worker.js:47` | URL do WebSocket fixa, fora do `settings.toml` | 5 |
| `game/gbf.py`, `util/calibration.py`, `tests/` | Importam módulos que não existem mais | — |

---

## Manutenção

Levantamento de 21/12/2026.

- **Python.** Dependências travadas em março de 2025; quase todas têm versão major nova.
  O numpy 1.26.4 não tem wheel para Python 3.13. `websockets` 14 ou mais novo quebra a
  assinatura `handler(self, websocket, path)` de `server/gbf_websocket.py:33`.
- **Extensão.** Os dois arquivos não têm imports. Webpack, babel e as dependências npm
  podem sair, o que elimina as 24 vulnerabilidades do `npm audit`.
- **CI.** `actions/checkout`, `setup-python` e `setup-node` em v2; Node 23 fora de
  suporte. O repositório não tem tags nem releases.
- **README.** `poetry shell` saiu do núcleo no Poetry 2.
- **`docs/humanized-input.md`.** Revisar a leitura da detecção 1001.

---

## Histórico

- 21/12/2026: documento criado. Item 1 detalhado como primeira alteração.
