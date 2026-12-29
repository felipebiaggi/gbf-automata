# Input Humanizado — Design Doc

> Síntese da discussão sobre como tornar o input do bot (movimento, clique, timing)
> estatisticamente indistinguível de um humano. Inclui modelo de ameaça, benchmark do
> **source code de bots reais** (OSRS/web), as 4 dimensões do problema, plano de
> implementação ancorado no código atual (`gbf_automata/util/`) e estratégia de
> wrappers C/C++.

---

## 1. Contexto e modelo de ameaça

O `gbf-automata` observa o DOM via extensão (sensor) e age via `pyautogui` (atuador).
O risco de detecção **não** vem da extensão (ela só lê o DOM, não injeta nada), e sim do
**padrão de input** gerado no atuador.

O anticheat client-side do GBF (analisado a partir de código extraído) usa heurísticas
simples. A relevante para nós:

| Código | Detecção | Regra |
|--------|----------|-------|
| **1001** | Input automatizado | 3+ cliques sucessivos numa janela de ~5s **sem mudança de posição** |

> Os outros códigos (hook de XHR/Ajax 2002/10102, game-speed 7001-7002, DOM injetado
> 9001-9005) **não** nos atingem porque nossa arquitetura não hooka nada nem injeta
> elementos. A **1001 é o único vetor real**.

> **IMPORTANTE — a 1001 não analisa o formato da trajetória.** Ela só checa
> "posição mudou?" + frequência. Logo, *qualquer* movimento não-instantâneo + variação
> no ponto de clique já a derrota. Toda a sofisticação de curva abaixo é **hedge contra
> detecção futura / server-side**, não requisito para o GBF de hoje.

### Estado atual do código (os 3 gatilhos da 1001, todos presentes)

`gbf_automata/util/move.py`:
```python
pyautogui.moveTo(*image_model.center())  # 1) sempre o CENTRO exato
pyautogui.click()                         # 2) sem trajetória (teleporte)
```
`gbf_automata/util/delay.py` e `rng.py`: timing **uniforme** (3) — distribuição não-humana.

**Hoje o bot clica no mesmo pixel, instantaneamente, em intervalos uniformes.** É
exatamente a assinatura que a 1001 procura.

---

## 2. O problema se decompõe em 4 dimensões independentes

Tratar "movimento humanizado" como um problema só é o que o torna intimidante.
São quatro problemas separados, cada um com a ferramenta/distribuição certa:

| Dimensão | O que é | Gatilho 1001 que ataca |
|----------|---------|------------------------|
| **1. Ponto de clique** | Onde dentro do botão | "sem mudança de posição" |
| **2. Trajetória** | Caminho do cursor até o alvo | "input automatizado" (teleporte) |
| **3. Duração do movimento** | Quanto tempo o movimento leva | frequência / timing |
| **4. Delay** | Espera entre ações e cliques | frequência |

---

## 3. Teoria: estado da arte por dimensão (e o que é medido vs. transferido)

> ⚠️ **Leia a seção 5 antes de implementar.** Esta seção é o pano de fundo teórico.
> O que os bots reais de fato usam (seção 4) é mais simples — e a teoria abaixo serve
> como *prior*, não como gerador.

| Dimensão | Modelo "SOTA" teórico | Origem | Medido direto em mouse? |
|----------|----------------------|--------|-------------------------|
| **Clique** | Gaussiana 2D, σ ∝ amplitude/MT (**lei de Schmidt**) | Movimento humano | Parcial |
| **Trajetória** | **Minimum-jerk** (Flash-Hogan 85) + **2/3 power law** (Viviani 83) | Braço/desenho | ⚠️ Teoria transferida |
| **Duração** | **Lei de Fitts** `MT = a + b·log₂(2D/W + 1)` | Estilete 1954 | ✅ Re-validada (Card 78, ISO 9241-9) |
| **Delay** | **Ex-Gaussian** (μ, σ, τ) | Tempo de reação | ✅ Device-agnóstica |

### 3.1 A armadilha temporal — "qual algoritmo" é o eixo ERRADO

Toda lei/algoritmo público e antigo é **fingerprintável**. Exemplos:
- "Bézier é usado em bots públicos há 5+ anos" → detectável (comentário de ~2016).
- Mas **WindMouse é de ~2009** ("pilar da comunidade há mais de uma década") → ainda
  mais antigo e exposto.

Logo, **trocar Bézier por WindMouse não te esconde** — ambos são públicos e velhos.
A detecção moderna (Botwatch/Jagex, reCAPTCHA, DataDome) usa **classificadores ML sobre
features estatísticas** da trajetória, não "isto tem formato de Bézier?". Contra ML, o
nome do algoritmo importa pouco; importa se a **distribuição de saída** cai na nuvem
humana.

**Os eixos que envelhecem bem:**
1. **Fidelidade estatística** ao humano (não o nome do algoritmo).
2. **Entropia/parametrização por instância** (não o uso canônico/default).
3. **Privacidade do método** — dado que *você* gravou é unicamente não-fingerprintável.

### 3.2 O nível verdadeiramente empírico: mouse dynamics

Existe um campo dedicado a movimento de mouse humano real (biometria comportamental),
com datasets públicos que são a *ground truth* (já incluem aceleração do SO, clutching,
ruído):
- **Balabit Mouse Dynamics Challenge**, **SapiMouse** (Antal et al.), Chao Shen, DFL.

Geradores data-driven (acadêmicos, sem lib madura): **BeCAPTCHA-Mouse** (modelo
neuromotor + GAN treinado em dado real) e **Sigma-Lognormal / Kinematic Theory**
(Plamondon). **Overkill para o GBF**; relevante só contra DataDome/reCAPTCHA.

---

## 4. Benchmark: o que o SOURCE CODE de bots reais mostra

Leitura direta do código-fonte dos geradores open-source mais usados (os mesmos que
muita gente pluga em bots comerciais). Duas perguntas: **(a) rotacionam o algoritmo?**
**(b) como geram os "pesos"?**

### 4.1 (a) Eles rotacionam o algoritmo? — **Não.**

| Bot | Algoritmo | Rotaciona? | Camada de injeção |
|-----|-----------|------------|-------------------|
| **ChromaScape** (OSRS) | WindMouse | ❌ | **RemoteInput** ("mouse virtual" no cliente) |
| **ghost-cursor** (web) | Bézier | ❌ | DOM / CDP |
| **HumanCursor** | Bézier | ❌ | pyautogui / Selenium |
| **windmouse** (lib py) | WindMouse | ❌ | pyautogui / AHK |

Cada bot escolhe **um** algoritmo e o torna **estocástico a cada passo**. A variação não
está em *qual* algoritmo, está *dentro* dele.

### 4.2 (b) Como geram os pesos? — **Constantes + jitter uniforme por passo. Nada treinado.**

**Camada 1 — presets grosseiros (constantes hardcoded):**
ChromaScape `WindMouse.java`:
```
slow:   gravity=5.0, wind=1.0, speed=20
medium: gravity=4.5, wind=1.5, speed=30   (default)
fast:   gravity=6.0, wind=2.0, speed=50
```
Lib Python `windmouse`: `G=9, W=3, M=15, D=12` (hardcoded).

**Camada 2 — a entropia real: aleatoriedade a CADA iteração do integrador:**
- WindMouse: vento re-sorteado por passo `(2*rand-1)*wind/sqrt5`; clip de velocidade
  `maxStep/2 + rand*maxStep/2`; `maxStep` reseta pra `rand*3+3` quando pequeno.
- ChromaScape extra: `targetArea = randInt(10,25)` por segmento; `maxStep` com **1/6 de
  chance de virar 2**; timing entre passos `randInt(100/speed)*12` (clamp 10ms, ×0.9);
  pausa entre waypoints `randInt(1,150)ms`.
- ghost-cursor: lado ±1; midpoint aleatório na linha; spread perpendicular (clamp
  2–200px); overshoot `radius*sqrt(rand)` em ângulo `rand*2π`; Fitts no nº de passos
  (`a + b*log₂(dist/width+1)`, mínimo 25 passos × `speed`).

> **Conclusão:** os "pesos" **não são aprendidos de dado humano**. A aparência humana vem
> do **modelo físico** (vento+gravidade acumulando força) + **jitter uniforme por passo**.
> É bem mais simples do que a fama sugere.

### 4.3 Ponto de clique — confirma a Gaussiana-Schmidt

ChromaScape `ClickDistribution.java` = **Gaussiana 2D** (`MultivariateNormalDistribution`)
centrada no retângulo do alvo, σ por faixa de tamanho, **re-amostra até cair dentro**:
```
alvo ≥50px → σ = dim/4.0   (espalha mais)
alvo ≥25px → σ = dim/7.0
alvo ≥15px → σ = dim/8.0
senão      → σ = dim/9.0   (alvo pequeno, aperta)
alvo <5px  → retorna o centro direto
```

### 4.4 O diferencial real NÃO é o movimento — é a injeção + comportamento

A matemática do movimento é **pública e simples**, logo não é onde está a sobrevivência.
O que separa bots que duram:
1. **Injeção** — ChromaScape usa **RemoteInput** (segundo mouse virtual dedicado ao
   cliente, não move o mouse do SO). Tier "Looking Glass". É o degrau mais importante.
2. **Comportamento** — `Idler.java`, pausas, breaks, e o truque citado como mais humano:
   **errar o clique e corrigir** (misclick + correção).
3. **Entropia** por toda parte, a cada passo.

---

## 5. Plano de implementação (revisado pelo source code)

Objetivo: substituir o teleporte-no-centro + timing-uniforme por input humanizado, **sem
quebrar a interface `move(element)`** consumida pelos states (`raid_state.py`, etc.).

> Correção vs. versão anterior deste doc: abandonado o "MotorProfile" parametrizado
> (Fitts a/b, ex-Gaussian μ/σ/τ) por ser over-engineered. Bots reais usam **presets
> grosseiros + jitter por passo**. Seguimos esse padrão.

### Ordem por impacto (custo → benefício)

| # | Item | Mata a 1001? | Esforço |
|---|------|--------------|---------|
| 1 | **Ponto de clique Gaussiano** (port do `ClickDistribution`) | ✅ direto | ~15 linhas |
| 2 | **Delay não-uniforme** (log-normal/ex-Gaussian) | ✅ | ~3 linhas |
| 3 | **Trajetória WindMouse** (lib `windmouse`) | ✅ (anti-teleporte) | 1 dependência |
| 4 | **Preset por instância** (slow/medium/fast) | hedge | pequeno |
| 5 | **Misclick + correção ocasional** | hedge | pequeno |
| 6 | **Clique nativo `SendInput`** (injeção) | hedge forte | wrapper C |

> **Para o GBF de hoje, itens 1+2 já resolvem.** 3–6 são hedge contra detecção
> futura/server-side, no estilo do que OSRS precisa fazer.

### Fase 1 — `rng.py`: distribuições humanas (substitui o uniform)

```python
def ex_gaussian(mu, sigma, tau):
    return rng.normal(mu, sigma) + rng.exponential(tau)

def gauss_click_point(cx, cy, w, h):
    # Port do ClickDistribution do ChromaScape: σ por faixa de tamanho, reamostra
    def divisor(dim):
        if dim >= 50: return 4.0
        if dim >= 25: return 7.0
        if dim >= 15: return 8.0
        return 9.0
    if w < 5 or h < 5:
        return cx, cy
    sx, sy = w / divisor(w), h / divisor(h)
    while True:
        x, y = rng.normal(cx, sx), rng.normal(cy, sy)
        if abs(x - cx) <= w / 2 and abs(y - cy) <= h / 2:
            return x, y
```

### Fase 2 — `delay.py`: trocar uniform por log-normal/ex-Gaussian

```python
def random_delay(profile) -> None:
    d = max(0.1, ex_gaussian(profile.delay_mu, profile.delay_sigma, profile.delay_tau))
    time.sleep(d)
```

### Fase 3 — `move.py`: trajetória WindMouse (lib pronta) + clique gaussiano

Manter o template matching; trocar **só** as duas últimas linhas:

```python
# ANTES
pyautogui.moveTo(*image_model.center())
pyautogui.click()

# DEPOIS
cx, cy = image_model.center()
tx, ty = gauss_click_point(cx, cy,
                           image_model.template_width,
                           image_model.template_height)   # dim. 1
wind_mouse_move(tx, ty, preset=profile.speed_preset)       # dim. 2+3 (lib windmouse)
maybe_misclick_and_correct(tx, ty)                          # comportamento (opcional)
click_native(tx, ty)  # SendInput; fallback pyautogui.click()
```

- **Trajetória:** lib `AsfhtgkDavid/windmouse` (tem `pyautogui_controller`); `G=9,W=3,M=15,D=12`
  + jitter por passo já embutido. **Não reimplementar nem treinar nada.**
  Alternativa zero-dependência: vendorizar as ~30 linhas do WindMouse.
- **Não usar HumanCursor** (é Bézier; WindMouse tem as imperfeições de pixel preferidas
  pela cena e evita o fingerprint conhecido do Bézier).

### Fase 4 — Preset por instância (entropia ENTRE instalações)

Em vez de um perfil parametrizado complexo, sortear **uma vez por sessão**:
```python
@dataclass(frozen=True)
class Profile:
    speed_preset: str   # choice(["slow","medium","fast"]) — pondera "medium"
    delay_mu: float; delay_sigma: float; delay_tau: float  # jitter leve nas faixas
    misclick_prob: float  # ex.: U(0.03, 0.12)
```
Isso dá a cada instalação uma assinatura própria sem a complexidade do MotorProfile.

### Fase 5 — Misclick + correção (comportamento)

Com prob. `misclick_prob`: clicar num ponto deslocado (poucos px fora do alvo), micro-pausa,
e então corrigir pro ponto certo. Citado pela cena de OSRS como o sinal mais "humano".

### Fase 6 (opcional, futuro) — validação data-driven

Baixar SapiMouse, extrair distribuições reais (velocidade, curvatura, intervalos) e
comparar (KS-test) com as trajetórias geradas. Sobe de "parece humano" para "calcado em
humano gravado". Só se algum dia o GBF adicionar análise ML/server-side.

---

## 6. Interop Python ↔ C/C++ e a camada de injeção

A matemática (Fase 1–5) resolve a 1001 **em Python puro** — não precisa de C/C++. O valor
real de ir nativo é a **camada de injeção** (Fase 6 da tabela), que é o que separa bot de
elite (RemoteInput/Looking Glass) de color bot externo.

### Por que injeção importa (lição do ChromaScape)

`pyautogui.click()` gera input genérico do SO. Um clique via **`SendInput` (WinAPI,
`user32.dll`)** produz eventos de baixo nível mais próximos de hardware real. Não dá para
injetar *dentro* do cliente do GBF como o RemoteInput faz no RuneLite, mas `SendInput` já
é um degrau acima do `pyautogui`.

> No browser ainda haveria a opção de disparar eventos sintéticos no DOM via a extensão
> (análogo ao Looking Glass), **mas** o anticheat detecta `event.isTrusted === false`.
> Logo, input físico humanizado (`SendInput`) continua sendo a aposta certa.

### Opções de FFI (da mais simples à mais robusta)

| Mecanismo | Quando usar | Custo |
|-----------|-------------|-------|
| **ctypes** | Chamar `user32.dll` (`SendInput`) ou uma `.dll` C própria | Zero build; stdlib |
| **cffi** | C com header; mais seguro que ctypes | Leve |
| **pybind11** | Embrulhar C++ (classes/STL) com API pythônica | Precisa compilar |
| **Cython** | Acelerar Python "quase-C" gradualmente | Build incremental |

### Esqueleto do clique nativo (ctypes sobre user32.dll)

```python
# gbf_automata/util/native_click.py  — Windows-only
import ctypes
from ctypes import wintypes

user32 = ctypes.WinDLL("user32", use_last_error=True)
# montar INPUT structs (MOUSEEVENTF_MOVE | ABSOLUTE, LEFTDOWN, LEFTUP)
# e chamar user32.SendInput(n, ctypes.byref(arr), ctypes.sizeof(INPUT))

def click_native(x, y):
    try:
        _send_mouse(x, y)              # SendInput
    except Exception:
        import pyautogui; pyautogui.click(x, y)   # fallback
```

> `SendInput` é Windows-only — aceitável (o projeto já é win32). Isolar atrás de uma
> interface `Mover`/`Clicker` mantém o resto do código agnóstico e testável.

### Recomendação

Não comece pelo C/C++. A stack Python (Fases 1–5) resolve a 1001. Reserve o nativo para o
ganho concreto: **clique via `SendInput`** (Fase 6 da tabela), via a FFI mais barata
(`ctypes` sobre `user32.dll`, sem build system). Um wrapper C próprio só se for medir
ganho de performance gerando trajetória em lote — improvável de ser necessário.

---

## 7. Resumo executivo

- A única detecção que nos atinge é a **1001** (posição fixa + frequência) — e ela
  **não olha o formato da trajetória**.
- O código atual aciona os 3 gatilhos: centro exato, teleporte, timing uniforme.
- **Bots reais (source code) não rotacionam algoritmo nem treinam pesos** — usam **um**
  algoritmo (WindMouse/Bézier) + presets hardcoded + **jitter uniforme por passo** +
  **Gaussiana 2D no clique**. A sobrevivência vem da **camada de injeção** (RemoteInput)
  e do **comportamento** (misclick, idle), não da matemática da curva.
- "Qual algoritmo" é o **eixo errado** (todos viram conhecidos). O que envelhece bem:
  **fidelidade estatística + entropia por instância + método privado**.
- Plano: (1) clique Gaussiano — port do `ClickDistribution`, (2) delay não-uniforme,
  (3) WindMouse via lib `windmouse`, (4) preset por instância, (5) misclick, (6) clique
  nativo `SendInput`. **Itens 1+2 já matam a 1001 hoje.**
- C/C++ via `ctypes`/`user32.dll` vale só para o **clique nativo (`SendInput`)** — a
  camada de injeção, o único pedaço onde nativo bate Python.
