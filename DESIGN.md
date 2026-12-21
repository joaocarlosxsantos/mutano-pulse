# Mutano Pulse — Design System (`DESIGN.md`)

## Direction (5 lines)

- **Product:** Central privada de telemetria, saúde HTTP e métricas multi-site para operar projetos web em tempo real.
- **Character:** Preciso, calmo, instrumental.
- **World:** Estação de telemetria e instrumentos de precisão — modo claro em papel técnico mineral frio e modo escuro em grafite profundo + AMOLED verdadeiro, com bordas hairline de baixa opacidade, zero gradientes decorativos e zero glows.
- **Moments:** Gráfico comparativo dominante (`OverviewCharts`) e gráficos individuais de latência/tráfego com grade técnica sutil, eixos em fonte monoespaçada tabular e tabela de sites com colunas alinhadas de status vivo, latência e uptime.
- **Signature:** Marca geométrica plana **Mutano Pulse** (SVG de traço único em cor sólida representando pulso de osciloscópio) + indicador de status vivo alinhado em coluna fixa com latência tabular em `JetBrains Mono`.

---

## Color Tokens

Todos os pares de texto/fundo atingem contraste mínimo **WCAG AA >= 4.5:1** nos dois temas.

### Light (Papel técnico mineral)

| Token | Hex | Uso |
| :--- | :--- | :--- |
| `--bg` | `#F4F5F7` | Fundo da página |
| `--surface` | `#FFFFFF` | Painéis e cartões elevados |
| `--surface-2` | `#ECEEF2` | Controles, inputs e cabeçalhos sutis |
| `--surface-3` | `#E2E5EB` | Hover e estado ativo neutro |
| `--border` | `#DCE0E6` | Bordas hairline |
| `--text` | `#111318` | Texto primário |
| `--text-muted` | `#525866` | Texto secundário e metadados |
| `--acento` | `#0052CC` | Cobalto técnico (ação primária, seleção, série principal) |
| `--on-acento` | `#FFFFFF` | Texto sobre `--acento` |
| `--text-in` | `#0D7A4B` | Semântico: online / positivo |
| `--text-warn` | `#9A5B00` | Semântico: degradado / atenção |
| `--text-out` | `#C42B2B` | Semântico: offline / erro |
| `--text-info` | `#1D4ED8` | Semântico: latência / série secundária |

### Dark AMOLED (Grafite profundo + preto absoluto)

| Token | Hex | Uso |
| :--- | :--- | :--- |
| `--bg` | `#000000` | Fundo AMOLED verdadeiro |
| `--surface` | `#0B0D11` | Painéis e cartões em grafite profundo |
| `--surface-2` | `#13161D` | Controles, inputs e cabeçalhos sutis |
| `--surface-3` | `#1C2029` | Hover e estado ativo neutro |
| `--border` | `#222631` | Bordas hairline |
| `--text` | `#F2F4F8` | Texto primário |
| `--text-muted` | `#9CA3B2` | Texto secundário e metadados |
| `--acento` | `#38BDF8` | Ciano instrumental (ação primária, seleção, série principal) |
| `--on-acento` | `#05070A` | Texto sobre `--acento` |
| `--text-in` | `#34D399` | Semântico: online / positivo |
| `--text-warn` | `#FBBF24` | Semântico: degradado / atenção |
| `--text-out` | `#F87171` | Semântico: offline / erro |
| `--text-info` | `#60A5FA` | Semântico: latência / série secundária |

---

## Typography

- **Interface (`--font-sans`):** `Instrument Sans` (`400`, `500`, `600`) via `next/font/google`.
- **Telemetria (`--font-mono`):** `JetBrains Mono` (`400`, `500`, `600`) via `next/font/google` para latência (`ms`), rotas, slugs, hashes públicos, eixos de gráficos e timestamps.
- **Regras:**
  - Pesos restritos a `400`, `500` e `600` (sem `700`–`900`).
  - **Sentence case** em todos os cabeçalhos, tabelas e labels (proibido `uppercase tracking-wider`).
  - `tabular-nums` (`.tnum`) obrigatório em todo número, percentual, latência e contagem.

---

## Spacing, Radii & Icons

- **Escala de espaçamento:** Múltiplos de `4px` (`4, 8, 12, 16, 20, 24, 32`).
- **Raios aninhados:**
  - Modais / painéis externos: `16px` (`rounded-2xl`)
  - Cartões principais: `12px` (`rounded-xl`)
  - Controles, botões, inputs e células internas: `8px` (`rounded-lg`)
  - Pills de status e segmentos internos: `6px` (`rounded-md`) ou `rounded-full` apenas em badges compactos de status.
- **Ícones:** Exclusivamente `lucide-react` em `16px` (`h-4 w-4`) ou `18px` (`h-[18px] w-[18px]`) com `strokeWidth={1.5}` (sem emojis como ícone).
- **Alvos táteis:** `min-h-11 md:min-h-9` em todos os controles interativos, com focus ring visível só no foco por teclado (`focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)]`).
- **Motion:** Transições explícitas (`transition-colors`, `transition-[transform,opacity]`) de `150ms–180ms` `ease-out`, sem bounce, sem `transition-all` e respeitando `prefers-reduced-motion` + `useReducedMotion()`.
