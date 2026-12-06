# Contract: requirements-gathering AI ("ghost text")

Fixed by the coordinator so that the model, the backend and the interface can be
written in parallel. Consumers code against this document.

## What it is

A specialist in **requirements gathering** that reads the ticket being
written (title, description, comments, entity, project, type, attachments) and
suggests, as **ghost text** (grey, ahead of the cursor, accepted with `Tab`),
what to write next and what is still missing.

The yardstick is **Lesson 18-3 of the leveling course** (`/mnt/nivelamento/Aula18-3/Aula18-3.md`,
1668 lines), material that IT and Quality attended together. The model does not
invent a methodology: it applies **that one**.

## The methodology (summary; the source is the lesson)

- **Problem ≠ requirement ≠ solution.** A requirement describes behavior; a solution
  suggestion comes separately and marked, and the requirement stands without it.
- **Canonical form:** "the system must …", active voice, positive, one behavior
  per requirement.
- **Eight characteristics:** necessary, unique, unambiguous, complete,
  consistent, **verifiable**, feasible, traceable (source of the rule).
- **Always a numeric example**, showing the calculation, with rounding, zero and
  empty defined.
- **Acceptance criteria in GIVEN / WHEN / THEN** (`DADO` / `QUANDO` / `ENTÃO` in the Portuguese text the model reads): GIVEN has an input,
  WHEN has a single action, THEN has a verifiable value; at least one exception
  scenario.
- **Acceptance checklist in 8 blocks**: identification, context, reproduction,
  requirement, numbers, acceptance criteria, scope, priority. Any "no" →
  gathering is still incomplete.
- **Two templates**: fix and improvement. Both end in acceptance
  criteria, because that is the item that becomes a test.

## Model infrastructure (10.1.2.189, user `quality`, RTX 4090)

Follows the existing pattern in `/opt/ia-local-proxy-extended` (Iara/Capi):
**copy the structure, do not invent another**: `src/`, `dataset/`, `lora/`,
`docker-compose.yml`, `serve_llm.sh`, `retrain.sh`, `*.service`, `*.timer`.

| item | value |
|---|---|
| directory | `/opt/ia-requisitos` |
| base | Qwen3.5-4B (GGUF Q6_K already downloaded in `/opt/ia-local-proxy-extended/models/gguf/`) |
| LLM (llama.cpp) | port **8083** (8081, 8082 and 8100 are already taken) |
| API | port **8101** |
| training | QLoRA/Unsloth reusing `/opt/rag/trainvenv` and the llama.cpp clone |
| VRAM | ~10 GB free; the 4B adapter takes ~4.3 GB |

## Model API

`POST http://10.1.2.189:8101/sugerir`, authenticated by key (`X-API-Key`), in the
same key scheme as `capi_api.py`.

```jsonc
// request
{
  "campo": "titulo | descricao | comentario",
  "texto_atual": "what has already been typed (may be empty)",
  "cursor": 123,                       // cursor position in texto_atual
  "contexto": {
    "tipo": "correcao | melhoria | duvida | null",
    "projeto": "Recursos Humanos",
    "entidade": "Prefeitura de X",
    "titulo": "…",                     // when the field is descricao/comentario
    "descricao": "…",                  // when the field is comentario
    "comentarios": ["…"],              // the latest ones, in order
    "anexos": [{"nome": "erro.png", "texto_extraido": "…"}]
  }
}
```

```jsonc
// response
{
  "sugestao": "text to show as ghost text, continuing from where the cursor is",
  "faltando": [                         // checklist items not yet met
    {"bloco": "Números", "item": "Falta um exemplo numérico com a conta."}
  ],
  "confianca": 0.0
}
```

Rules: **never** rewrite what the user has already typed; the suggestion continues the
text; return an empty `sugestao` when there is nothing useful to say (better to
stay quiet than to get in the way of whoever is typing); latency ceiling of 2 s, otherwise the
frontend discards it.

> **Corrected after measurement.** The 2 s ceiling was my guess. Measured on the local
> model: title ~1.0 s, comment ~1.5 s, **description ~2.2 s (up to 2.7 s)**, and the
> attachment's OCR adds on top. With 2 s the description suggestion, the most useful of
> the three, was lost half the time. It became **5 s on the server and 6 s in the
> browser**: whoever gives up first has to be the server, otherwise the browser
> drops a response that was already on its way.

## Attachments and images

Tickets have screenshots, and that is where the error text usually is. The Plane
backend resolves the attachments and sends the **extracted text** of each image in the
`texto_extraido` field; the model is text-only. Who does the extraction and how is described
in the model worker's task.

## The AI provider is swappable (owner requirement)

> "in Avião the AI address and the response format (openAI, llama, etc.) must be
> configurable because I may change the provider later"

The local model described above is **the default provider, not the only one**. Plane
cannot be married to it: address, protocol format, credential and model name
are configuration, and switching provider means changing an environment variable,
not touching code.

**Strategy + Factory**, as the project pattern dictates: a provider interface,
one implementation per format, a map that resolves by name. No
`if/else` choosing the provider in the middle of the route.

```
ProvedorDeIa (interface)
  sugerir(contexto): Promise<{ sugestao, faltando }>

  aviao      → this contract's /sugerir (native format, the default)
  openai     → POST /v1/chat/completions, response in choices[0].message.content
  llamacpp   → POST /completion, response in .content
  ollama     → POST /api/chat, response in .message.content
```

The non-native formats do not return a ready-made `faltando`: whoever
implements the provider sends the request as JSON and extracts the two parts from the
response, degrading silently when the model does not cooperate (a blank suggestion is
worth more than a wrong one).

Adding a new provider later must be **one file and one line in the map**.

| variable | what it is for | default |
|---|---|---|
| `IA_REQUISITOS_URL` | service base address | empty → feature **off** |
| `IA_REQUISITOS_FORMATO` | `aviao` \| `openai` \| `llamacpp` \| `ollama` | `aviao` |
| `IA_REQUISITOS_CHAVE` | credential; never reaches the browser | empty |
| `IA_REQUISITOS_MODELO` | model name, for the formats that ask for it | empty |
| `IA_REQUISITOS_TIMEOUT_MS` | wait ceiling | `2000` |

An unknown format does not bring the server down: it falls back to the behavior of a feature
turned off and logs a warning.

## Integration in Plane

- Route in `apps/api-ts`: `POST /api/v1/workspaces/:slug/ia/sugestao-de-requisito/`
  builds the context (including attachments), calls the configured provider, returns
  the suggestion. The AI key **never** goes to the browser.
- The route writes an LGPD trail (`recordAudit`) like the rest of the system.
- If the AI is down or times out, the route returns
  `{"sugestao": "", "faltando": []}` with 200: **writing a ticket must not
  depend on the AI being up**.
- Interface: ghost text in the description editor, in the title field and in the
  comment box. `Tab` accepts, `Esc` discards, typing replaces.
- **The text goes with its line breaks.** The editor stores HTML; whoever sends
  to the AI converts with `textoDoEditor` (web) or `semHtml` (api-ts), and both
  put `\n` where the block ended. Using `sanitizeHTML` directly glues the end of one
  paragraph to the start of the next (`…ofícioSituação atual`), and the model's
  checklist, which looks for a concept by word boundary and reads GIVEN/WHEN/THEN
  criteria by line, starts charging the author for what they wrote.
  Measured on the Sanctions ticket: a score of 86 with the line breaks, 56 without them.

---

# Part 2: Analysis on save (owner's request)

> "when clicking save, show a loading and send it to the AI, then it
> analyzes it with the acceptance checklist, the rules, 5 whys and everything and gives
> feedback with a suggestion and what can be improved in the ticket. always. you can
> even put in the modal an acceptance indicator with a percentage and the missing
> indicator. everything configurable (whether it must pass the AI, etc.) in the
> settings, leave it active in ours. ticket comments too."

The ghost text helps **while** writing. The analysis closes the loop **at the
moment of saving**: it runs the whole acceptance checklist, applies the lesson's rules and the
**five whys** (Part 2 of Lesson 18-3, "The Five Whys Technique"), and returns a score,
what is missing and what can be improved.

## Model API: `POST /analisar`

```jsonc
// request: same context as /sugerir, with the full text
{
  "campo": "chamado | comentario",
  "titulo": "…", "descricao": "…", "comentario": "…",
  "contexto": { /* same as /sugerir: tipo, projeto, entidade, anexos… */ }
}
```

```jsonc
// response
{
  "aceitacao": 62,                    // 0–100: how much of the checklist is met
  "blocos": [                          // one per checklist block, in the lesson's order
    {"bloco": "Identificação", "percentual": 100, "faltando": []},
    {"bloco": "Números", "percentual": 0,
     "faltando": ["Falta um exemplo numérico mostrando a conta."]}
  ],
  "porques": [                         // only when the root cause is not clear
    "Por que o total sai errado? …", "…"
  ],
  "feedback": "short, direct text saying what to improve",
  "sugestoes": ["ready-to-paste snippet", "…"]
}
```

`aceitacao` is **computed by the deterministic checklist** (`checklist.py`), not
requested from the model: a score must be reproducible. The model writes `feedback`,
`sugestoes` and `porques`.

## Configuration: per workspace

It goes in `WorkspaceSetting` (key/value table that **already exists**), key
`ia_requisitos`. **No migration.**

```jsonc
{
  "fantasma_ativo": true,          // the ghost text while typing
  "analise_ativa": true,           // the analysis on save
  "analise_em_comentarios": true,
  "modo": "avisar",                // "avisar" | "exigir" | "silencioso"
  "minimo_aceitacao": 70,          // only used in "exigir" mode
  "mostrar_indicador": true        // the % meter in the modal
}
```

- **avisar** (warn): shows the analysis and lets it save anyway. It is the default.
- **exigir** (require): below `minimo_aceitacao` saving is blocked, with what
  is missing on screen. It exists because the owner asked for it, but it must **never** be the default for
  whoever installs Avião.
- **silencioso** (silent): analyzes and stores, without interrupting.

In the `quality` workspace (ours) it starts **active**, mode `avisar`.

## Interface

- On save: loading state on the button, analysis, and then the result.
- Acceptance meter as a percentage in the modal, with the missing blocks
  listed: the reader has to know **what** is missing, not just that something is.
- Same treatment in the comment box.
- **The AI never stops you from working**: when it is down, errors or times out, the
  ticket saves normally, including in `exigir` mode (blocking because of
  an unavailable service would be worse than not having the feature).

## True vision

The Qwen3.5-4B already on the machine is natively multimodal and the vision tower is
on disk (0.67 GB, against ~5 GB free). Converting to `mmproj` and passing
`--mmproj` to the server replaces OCR with real reading of the screenshot. Tesseract
**stays as a fallback** when the conversion is not available.

---

# Part 3: Improve with AI, side by side, the author decides

> "you do not need to block, just show a diff of before and after and the
> user chooses whether to keep it"
>
> "That way it is not something automated saying whether it is good or not, the user
> decides, they see the AI's message and theirs side by side with the diff and decide whether
> to keep the AI's"

## What was wrong

Two automatic decisions got between the AI and the author, and both were wrong:

1. **The "invented data" guard vetoed the proposal** and returned the text
   untouched. The false positive was trivial: the numbers `1.`, `2.`, `3.` of the lists
   generated by the template itself were read as fabricated data. Real result
   in production: the user clicked, waited, and got "Text improved" with
   **nothing** changed, which is worse than an error because it lies.
2. **The checklist decided "it is already good" (≥ 80%)** and did not even consult the model.

Both came down to the same defect: the machine judging in place of whoever wrote.

## How it works now

**The AI always proposes. The author always decides.** No veto, no automatic
"it is already good".

```jsonc
// response of /melhorar
{
  "texto": "<p>the proposal</p>",
  "mudou": true,                    // false only when there was no proposal
  "detail": "…",                     // only with mudou:false, when it can be explained
  "avisos": {                        // guard suspicions: they inform, they do not veto
    "perdidos":   ["4.2.1", "R$ 340,00"],
    "inventados": ["R$ 500,00"]
  },
  "aceitacao": {"antes": 12, "depois": 68}   // reference, not a verdict
}
```

- The proposal is **never** discarded because of a guard suspicion.
- The checklist **no longer decides** whether improving is worth it; the score becomes information
  shown alongside (before → after), to help choose.
- A list or section enumeration number ("4.2 Agencies") counts neither as invented
  data nor as lost data: at both ends it is numbering.
- **The author's text is the raw material.** A proposal that returns the template's skeleton
  in place of what they wrote is not delivered: the service measures how much of
  their subject survived and tries again. See "Ele SEMPRE devolve apenas a
  merda do template" (the service's own heading, in Portuguese; roughly "it ALWAYS just returns the template junk") in the service's README.
- `mudou: false` is kept for the honest cases of there being no proposal: the model
  failed, timed out, returned empty, or the text **does not fit entirely** in the
  model's context. In the latter case a `detail` comes saying the text's size and the
  limit, and the screen shows that sentence in place of the generic one, never a proposal
  written over half of the document.

## Interface

On clicking "Improve with AI", **the comparison opens**:

- **The author's text and the AI's side by side**, with the differences highlighted.
- **Keep mine** or **Use the AI's**: nothing is replaced without that choice.
- The `avisos` appear next to the apply button: "the AI may have lost
  `4.2.1`" is what lets you decide with information.
- The before → after score appears as a reference, without preventing anything.
- If the model did not produce a proposal, say so, and **never** say "content
  updated" without having updated, which is what happens today.
