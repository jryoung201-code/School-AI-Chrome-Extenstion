# Local Browser AI (school-PC edition)

A Chrome extension that answers questions about the current page or screen using
an AI model that runs on this computer. The extension includes the model so it
does not need to download AI files when used at school.

## Install on Windows (Load unpacked)

1. Install Git for Windows and Git LFS, then clone this repository so Git LFS
   downloads the model files.
2. In the project folder, run `npm ci` and then `npm run build`.
3. In Chrome, open `chrome://extensions`.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and choose the **`dist`** folder inside the project.
6. Optional: pin the extension from the puzzle-piece menu.

Chrome reads the extension from this folder, so do not move or delete it after
loading. To use it on a school computer without Node.js, build it on another
computer first, then copy the complete `dist` folder to the school computer.

If **Developer mode** or **Load unpacked** is turned off or hidden, your school or IT
administrator has disabled it. This extension cannot be installed there without their
approval, and nothing in this project works around that.

## First use

The `dist` folder includes the SmolVLM-500M model (about 490 MB). Load the
extension from that folder, open a normal website, and start asking questions.
The first request loads the bundled model; no model download or Hugging Face
connection is needed. `/download` remains as a command to load the model before
asking a question.

## Commands

| Command | What it does |
| --- | --- |
| `/ask <question>` | Ask about the visible screen (takes a screenshot of the tab) |
| `/page <question>` | Ask about the page's text (no screenshot, usually faster) |
| `/scan [question]` | Summarize the visible screen |
| `/write <instruction>` | Generate text and insert it into the text field you last clicked |
| `/download` | Load the model bundled with the extension (no network) |
| `/status` | Show whether the model is loaded, and CPU or GPU |
| `/lowmem on|off` | Small-RAM mode. **On by default.** CPU-only, shorter answers, less page text, smaller ONNX memory settings |
| `/clear`, `/hide`, `/help` | Clear chat, minimize, list commands |

Plain messages are treated as screen questions. Messages that start with "write", "type",
"enter" or "insert" are treated as `/write`. Requests for writing to paste in, such as
"tell me a story that I can paste in", are also treated as `/write`.

## What changed from the original

- SmolVLM-500M Q4 ONNX weights are bundled in `dist`; the extension cannot fall back
  to online model downloads.
- Removed the `debugger` permission and Google Docs typing. `/write` now works in normal
  text boxes, text areas and editable fields only; on `docs.google.com` it says so.
- Removed `/navigate`.
- Added `/page` (page text Q&A), `/download`, `/status` and `/lowmem`.
- Added a build-time model bundler that pins and verifies the model files, a service-worker
  keep-alive during long jobs, and plain-language errors.
- Screen questions keep prior user prompts but omit earlier AI answers, so a mistaken answer
  is less likely to be repeated on the next screenshot.
- Moved shared logic into `src/lib.js` with unit tests.
- Permissions are limited to `activeTab`, `scripting` and `storage`; the extension has no
  network host permissions.

## Size and memory limits

- The extension package is about 515 MB, including the 485 MB of Q4 ONNX model weights
  and small tokenizer/config files. It contains only the Q4 files needed for text and
  vision, not the repository's full-precision weights or other quantizations.
- **Small-RAM mode is the default.** It uses the CPU only, one thread, a small context,
  short answers, and ONNX settings that avoid extra memory buffers. Turn it off with
  `/lowmem off` only if you want longer answers or GPU use.
- The model is held in memory only while the extension's background worker is running.
  Chrome stops that worker soon after you stop asking questions, which frees the memory; the
  next question reloads the model from the extension's bundled files (no network).
- I have not measured the real RAM use. The 500M model needs more memory than the previous
  256M model; leave at least 1.5 GB free while using it, and more if you turn small-RAM
  mode off.

## Requirements (estimates, not measured)

- Windows PC with a current Chrome.
- Disk: about 520 MB for the extension.
- Expect short, simple answers. A 500M-parameter model can still make mistakes, so check anything
  that matters.

## Privacy

- Questions, page text and screenshots are processed on this computer and are not sent to
  any AI service. Chat history is stored in Chrome's local extension storage; screenshots
  are not saved.
- The extension makes no network requests at runtime. Its model and inference code are
  included in the installed extension.
- Many schools restrict extensions or AI tools. Use this only where your school allows it.

## Remove it or restore the original

- To remove the extension: `chrome://extensions` > Remove. This removes the bundled model
  with the extension.
- To clear only the chat: type `/clear`.

## Build from source (requires Node.js)

```text
npm ci
npm test
npm run build
```

`npm run build` writes the generated extension files to `dist`. The model files
are stored separately in `dist/models` using Git LFS. When the complete model
is present, the build verifies it without downloading it. If model files are
missing, the build downloads the pinned files from Hugging Face, so the build
computer needs internet access. Generated JavaScript and WASM build outputs
are not stored in this repository.

## What was and was not tested

Validated in the build environment:

- 14 unit tests pass (`npm test`).
- The production build bundles and verifies the model assets, and produces an extension
  manifest without remote-host permissions.

Not tested here:

- Loading the bundled model and generating answers in Chrome (WebGPU or CPU).
- Answer quality, speed and memory use on real school hardware.
- Behavior under a school's Chrome policies or web filter.

## Licenses

- Transformers.js: Apache-2.0 (`LICENSES/transformers-js-Apache-2.0.txt` in `dist`)
- ONNX Runtime Web: MIT
- SmolVLM-500M-Instruct: Apache-2.0, by Hugging Face. The bundled Q4 ONNX weights are
  unmodified; see `licenses/SmolVLM-500M-Instruct-NOTICE.txt`.
