# ABCurves — notas para o atuador de mouse

> **Estado:** pesquisa. Nada foi instalado, executado ou integrado.
> **Escrito em:** 21/12/2026.
> **Base:** leitura do repositório `optima-manent/ABCurves` (versão 2.0.0, último push em
> 26/09/2026: README, guia de integração, FAQ e estudo de detecção) e da transcrição do
> vídeo "We already detected your 2PC cheat setups" (canal crin, 25/11/2026).
> **Não lido:** `docs/TRAINING_AND_INFERENCE.md`, `docs/DATASET.md`, o código-fonte e o
> artigo do ProDMP. O que está aqui sobre treino e dados vem do README e do FAQ.

---

## 1. Por que este documento existe

O mouse sempre foi a parte mais fraca do bot:

1. Primeira versão: linha reta do ponto atual ao alvo (a "hipotenusa").
2. Segunda tentativa: WindMouse (`tests/wind_mouse.py`), também insatisfatório.
3. Hoje: `gbf_automata/util/move.py` teleporta o cursor (`pyautogui.moveTo` sem duração)
   e clica.

O vídeo apresentou o ABCurves como o estado da arte em movimento de mouse humanizado.
Este documento guarda o que ele é, como funciona, o que serve ao bot e o que não serve,
para a decisão de usar ou não ser tomada depois.

---

## 2. O que é

| Item | Valor |
|---|---|
| Repositório | https://github.com/optima-manent/ABCurves |
| Autor | "Optima Manent" (o "Dreamweaver" citado no vídeo) |
| Licença | Código MIT, dados CC BY 4.0 |
| Linguagem | Python 3.11+, com runtime C99 para o Renderer |
| Dependências (modo Continuous) | numpy >= 1.26, scipy >= 1.14, numba >= 0.61 |
| Dependência extra (modo Static) | torch >= 2.6 |
| Combinação testada pelo autor | Windows, Python 3.13, numpy 2.4.6, scipy 1.17.1, numba 0.66.0 |
| Instalação documentada | `git clone` + `pip install -e .` |
| Modelos | Já treinados e incluídos no repositório (poucos MB) |
| Dados de treino | Gravações de mais de 100 pessoas num aim trainer, a 1 kHz |

Projetos relacionados (não avaliados):

- `optima-manent/ABCurves-Capture`: gravador de telemetria de mouse e aim trainer do
  mesmo autor. Candidato para gravar o perfil de 256 relatórios (seção 3.4).
- `dexmEl/ABCurves-Lib`: porte C++20 de terceiros, com API Python.

---

## 3. Como funciona

### 3.1 Duas escalas, dois modelos

Um movimento de mouse é uma série temporal: a cada ~1 ms o mouse reporta dois inteiros
`(dx, dy)`. Há estrutura em duas escalas diferentes:

- **Forma** (centenas de ms): o movimento ganha velocidade, curva em direção ao alvo,
  freia e corrige.
- **Textura** (1 ms): os relatórios são inteiros, muitos são zero, o movimento chega em
  rajadas, e o ritmo muda com a velocidade, a mão e o hardware.

Um modelo só, tentando aprender as duas, mistura tudo. O ABCurves separa:

1. **Planner**: escolhe a trajetória suave (caminho, tempo, curva, chegada).
2. **Renderer**: converte a trajetória suave em relatórios inteiros de 1 ms com a textura
   de um mouse real.

### 3.2 O Planner: ProDMP e as 16 cabeças

**ProDMP** (Li et al., 2022) é uma técnica de robótica. Em vez de a rede prever centenas
de amostras `dx, dy`, ela prevê poucos pesos que misturam "padrões de movimento"
pré-calculados:

```text
trajetória(t) = condição de contorno + padrões de movimento(t) × pesos aprendidos
```

A posição e a velocidade do instante atual entram como condição de contorno, então a
continuação é suave por construção. A rede aprende a forma do movimento inteiro, não
cada passo.

**Por que 16 cabeças:** o mesmo começo de movimento admite vários finais humanos
válidos. Uma rede com uma saída só, treinada por erro médio, aprende a média deles, que
é uma curva sem graça que ninguém desenha. Com 16 cabeças e treino "o vencedor leva"
(a cabeça mais próxima do exemplo real aprende mais com ele), cada cabeça se especializa
num modo. Em uso, **uma** cabeça é sorteada; ele não gera 16 e escolhe a melhor.

### 3.3 Os dois planners

| | Static Planner | Continuous Planner (padrão na v2) |
|---|---|---|
| Entrada | Começo real de um humano (A→B) + alvo fixo | Alvo (pode mudar); histórico humano é opcional |
| Saída | Um final completo (B→C) | Fluxo contínuo, posição a cada 1 ms |
| Precisa de humano movendo o mouse | **Sim** | Não |
| Precisa de PyTorch | Sim | Não |
| É o modo descrito no vídeo | Sim (aim assist) | Não |
| Coberto pelo estudo de detecção | Sim | **Não** |
| Serve a um bot autônomo | Não | Sim |

O Continuous planeja 128 ms à frente, executa 32 ms e replaneja. É composto por várias
partes aprendidas: um motor ProDMP de 16 cabeças, um seletor que mantém coerência entre
escolhas sucessivas, modelos de parada e recomeço, e trajetórias de frenagem. Tem três
estados persistentes: movendo, freando e parado.

### 3.4 O Renderer

- Uma GRU pequena (largura 80, ~34 mil parâmetros, imagem de 44 KB) decide **quando**
  emitir e **qual** inteiro emitir.
- Um acumulador delta-sigma guarda a fração que sobrou do arredondamento até ela virar
  um count inteiro, para a textura não desviar o caminho planejado.
- Ele é condicionado por um **perfil**: exatamente 256 relatórios reais e consecutivos
  de 1 ms do mouse que se quer imitar. O perfil é preparado uma vez e reutilizado.
- Roda sem framework de ML. No Windows o repositório traz uma DLL pronta
  (`abcurves/_native/abcurves_renderer.dll`); o fonte C99 está em `runtime/c`.

### 3.5 Por que as tentativas anteriores falham, nesses termos

| Tentativa | Forma | Textura |
|---|---|---|
| Hipotenusa | Velocidade constante, curvatura zero, começa e para instantaneamente | Nenhuma |
| WindMouse | Um único processo aleatório escrito à mão (gravidade + vento), com os mesmos parâmetros em todo movimento; perfil de velocidade não aprendido de gente | Nenhuma; os passos têm a assinatura do laço de `sleep`, não de um mouse |
| ABCurves | Aprendida de gravações humanas, com vários modos | Aprendida, condicionada no mouse real |

---

## 4. A interface que interessa (modo Continuous)

Resumo do guia de integração. Só o planner:

```python
import abcurves

movement = abcurves.load(seed=2026, initial_xy=(0.0, 0.0))
movement.update_target((100.0, 30.0), timestamp_us=0)
bloco = movement.advance(500_000)   # dict com time_us[N] e xy[N, 2]
```

Planner + Renderer, saindo relatórios inteiros:

```python
from abcurves import ContinuousPipeline, CountTransform

stream = ContinuousPipeline(
    perfil_256_relatorios_reais,
    transform=CountTransform(radianos_por_count, y_down=True),
    initial_xy=(0.0, 0.0),
    seed=2026, renderer_seed=101,
)
stream.update_target((100.0, 30.0), timestamp_us=0)
saida = stream.advance(1_000)       # saida["reports"]: (dx, dy) inteiros, um por ms
```

Regras do contrato:

- **Unidades:** o Continuous trabalha em "counts angulares comuns" (1 count =
  0,0003509487 rad), com X para a direita e Y para cima. Não são pixels. A aplicação é
  quem mapeia seus alvos para esse espaço.
- **Tempo:** microssegundos desde a inicialização. Uma amostra por milissegundo.
- **Quem dita o ritmo é o chamador.** A biblioteca devolve movimento; ela não abre
  dispositivo, não agenda envio e não fala com o sistema operacional.
- **Manter a instância viva.** Ela guarda memória do seletor, estado de parada, sementes
  e 640 ms de histórico. Recriar a cada movimento joga isso fora. O Renderer também não
  deve ser reiniciado a cada plano.
- **Não é thread-safe.** Uma instância tem um dono.
- **Antes de receber um alvo**, o fluxo devolve movimento parado.
- **Primeiro uso compila kernels do Numba.** Carregar e aquecer antes de começar.

Custo medido pelo autor (Ryzen 7 9800X3D, já aquecido): 0,234 ms de mediana por chamada
de planejamento, 0,0255 ms por amostra de 1 ms servida do buffer.

---

## 5. Ressalvas para o gbf-automata

1. **O estudo de detecção cobre o modo Static, não o que usaríamos.** A frase do vídeo
   ("não consegui detectar de forma confiável") vale para a continuação de um movimento
   que um humano começou. O próprio README diz que um gerador que parte do nada precisa
   inventar tudo o que o prefixo humano entregaria (velocidade, direção, mão,
   sensibilidade, ritmo). Para o Continuous começando a frio não há resultado publicado
   no repositório.
2. **O estudo é pequeno e do próprio autor.** Painel de dez sessões, seis pessoas
   inéditas no teste a frio, sem intervalos de confiança, com os conjuntos de medidas
   que o autor escolheu. O FAQ diz que não há alegação de impossibilidade de detecção.
3. **Tarefa de treino diferente.** Os dados são de mira de FPS em aim trainer, em espaço
   angular e com entrada crua. Apontar para um botão numa página é outro tipo de
   movimento. A escala de conversão entre pixels e counts angulares é uma escolha nossa,
   e ela muda o "tamanho" do movimento aos olhos do modelo.
4. **Não garante chegada nem prazo.** A documentação cita uma aquisição sintética de 800
   counts que levou 7,87 s para assentar a 5,10 counts do alvo, e diz que o Continuous
   pode hesitar ou assentar devagar. O bot teria que clicar quando o cursor entrar no
   retângulo do botão, não quando o modelo "terminar".
5. **Não realimenta a posição real.** O fluxo presume que o movimento gerado foi
   executado. Ler o cursor de verdade e corrigir o alvo fica por nossa conta.
6. **A saída é um relatório relativo por milissegundo.** O `pyautogui` não serve para
   isso (posição absoluta, pausa de 0,1 s por chamada). É preciso `SendInput` com
   movimento relativo, num laço de 1 ms com temporizador de alta resolução. A aceleração
   do ponteiro do Windows ("Aprimorar precisão do ponteiro") distorce movimento relativo
   e teria que ficar desligada ou ser compensada.
7. **Só cobre o movimento até o alvo.** Duração do clique, pausa antes de clicar, o que
   o cursor faz entre ações e o ritmo da sessão continuam sendo problema nosso.
8. **O que uma página enxerga é diferente do que um anti-cheat de kernel enxerga.** A
   página não recebe relatórios crus do mouse. Recebe posições do cursor depois do
   Windows, em eventos de ponteiro. A forma e o tempo do movimento chegam inteiros; a
   textura chega transformada. O ganho do Renderer no navegador é menor do que no
   cenário do vídeo.
9. **Binário e pickles de terceiros.** O repositório traz uma DLL compilada e arquivos
   `.pt`. O fonte C está incluído, então dá para compilar a DLL em vez de confiar no
   binário. O modo Continuous usa `weights.npz`, não os `.pt`.

---

## 6. O que o vídeo acrescenta sobre mouse

Pontos do vídeo que se aplicam ao bot:

- **Curva + jitter + aleatoriedade parece humana em um movimento e deixa de parecer em
  milhões** (14:58). Quem analisa em massa encontra o padrão do programa. É a descrição
  do WindMouse.
- **Humanização são dois problemas** (16:00): os pacotes do mouse e a curva. Quem tenta
  resolver os dois juntos não resolve nenhum. É a separação Planner/Renderer.
- **Movimento não é decisão** (22:05). O movimento pode ser perfeito e a lógica entregar:
  repetir sempre a mesma jogada, ou reagir a uma informação que um humano ainda não
  teria. No bot isso é o sensor de DOM, que sabe que o botão está pronto antes de a
  animação terminar na tela.
- **"Não banido" não é "não detectado"** (24:02). Não levar ban em teste não valida nada.

O que não se aplica:

- Captura por HDMI, caixas USB, dois PCs e a flag de input injetado. Tudo isso é
  resposta a anti-cheat de kernel, que roda código nativo na máquina. O GBF no navegador
  é uma página e não enxerga nada disso.

Ressalva sobre a fonte: a afirmação de que o Vanguard já detecta todo o hardware e
segura os bans é crença do autor e dos entrevistados, não algo demonstrado no vídeo.

---

## 7. Onde encaixaria na arquitetura

Atrás da interface do atuador, como uma "mão" persistente:

- Uma instância de `ContinuousPipeline` viva durante a sessão inteira, dentro de uma
  thread do atuador.
- A FSM pede "clique neste retângulo". O atuador converte o retângulo em alvo, alimenta
  `update_target` e emite os relatórios de `advance` com `SendInput` relativo a cada
  1 ms.
- A cada bloco, o atuador lê a posição real do cursor e corrige o alvo.
- O clique sai quando o cursor está dentro do retângulo.
- O perfil de 256 relatórios é gravado uma vez do mouse real (Raw Input, ou o
  ABCurves-Capture).

Pré-requisitos que isso cria:

- O atuador precisa conhecer o retângulo do botão. Hoje ele só conhece o tamanho do
  template. Combina com a ideia de a extensão informar o `getBoundingClientRect()`.
- O atuador em thread dentro de um processo só, em vez da FSM em processo separado.

---

## 8. Experimento proposto (não executado)

Objetivo: saber se o modo Continuous a frio é utilizável para apontar para botões, antes
de mexer no bot.

1. Instalar o ABCurves num ambiente isolado, fora deste repositório, compilando a DLL a
   partir do fonte.
2. Gravar cerca de 50 movimentos reais até os botões do jogo, mais os 256 relatórios do
   perfil.
3. Gerar cerca de 50 trajetórias a frio para as mesmas distâncias, sem injetar nada no
   mouse.
4. Comparar duração, pico de velocidade, tempo até entrar no retângulo e desvio do
   caminho.

Critério de decisão:

- Se a frio ele leva segundos para chegar ou vaga pelo caminho, não serve como está.
- Se chega em tempo comparável ao humano, vale o passo seguinte: o laço de 1 ms com
  `SendInput` e a realimentação de posição.

---

## 9. Pontos em aberto

- **Leitura da detecção 1001.** `docs/humanized-input.md` a descreve como "3+ cliques em
  ~5 s sem mudança de posição". Em `anticheat/anticheat.js:101-112` não há comparação de
  posição: o contador sobe quando chega um `tap` sem coordenadas ou sem
  `mousedown`/`mouseup`/toque nos 5 s anteriores, e zera em qualquer tap normal. Por essa
  leitura, um clique real do sistema operacional nunca dispara a 1001, e a humanização do
  mouse é proteção contra o desconhecido, não correção de uma detecção ativa. Falta
  confirmar essa leitura e ver como o plugin de `tap` do jogo preenche `x` e `y`.
- **O que a página coleta de mouse.** O módulo `util/od` extraído não escuta
  `mousemove`. Não sabemos se outro módulo do jogo, ou o servidor, coleta.
- **Escala pixel ↔ count angular.** Sem definição.
- **Prioridade.** Há duas visões registradas: o mouse como a parte mais falha do bot, e
  o ritmo de sessão (volume, pausas, regularidade) como o sinal mais exposto, por ser o
  que o servidor vê sem depender de nada no cliente.

---

## 10. Relação com `docs/humanized-input.md`

| Fase daquele documento | Situação se o ABCurves for adotado |
|---|---|
| 1. Ponto de clique gaussiano | Continua valendo; é independente |
| 2. Delay não uniforme | Continua valendo; é independente |
| 3. Trajetória WindMouse | Substituída |
| 4. Preset por instância | Vira sementes e perfil do Renderer |
| 5. Misclick e correção | Continua sendo lógica nossa |
| 6. Clique nativo `SendInput` | Deixa de ser opcional: vira requisito técnico, porque a saída são relatórios relativos de 1 ms |

A justificativa original da fase 6 ("eventos mais próximos de hardware") não se
sustenta: o `pyautogui` no Windows já usa `user32`, e uma página não distingue os dois.

---

## Fontes

- https://github.com/optima-manent/ABCurves
- https://github.com/optima-manent/ABCurves/blob/main/docs/INTEGRATION.md
- https://github.com/optima-manent/ABCurves/blob/main/docs/FAQ.md
- https://github.com/optima-manent/ABCurves/blob/main/DETECTION.md
- https://arxiv.org/abs/2210.01531 (ProDMP; citado pelo projeto, não lido)
- https://www.youtube.com/watch?v=1iBMNN23zrc (vídeo; lido pela legenda automática)
