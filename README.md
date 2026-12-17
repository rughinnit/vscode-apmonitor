# APMonitor Language Support for VS Code

A local VS Code extension for writing and running APMonitor (`.apm`) model files.

The extension contributes an APMonitor file icon for `.apm` files and a single
Run action in the editor Run menu, the context menu, and a CodeLens at the top
of the file, similar to running a Python file.

## Features

- Syntax highlighting for the `Model`, `Variables`, `Parameters`, `Constants`,
  `Equations`, `Intermediates`, `Connections`, `Objects`, `Compounds`, and `File`
  sections.
- `minimize` and `maximize` keywords.
- Line comments with `!`, `%`, or `#`, as documented by APMonitor (VS Code's
  comment toggle uses `!`).
- Numbers, operators, APMonitor math functions, and variables.
- Folding for `Model ... End Model`, `Variables ... End Variables`, and other blocks.
- Automatic closing of `(` `)` and `[` `]`.
- Structural diagnostics:
  - `Model` without `End Model`,
  - `End` without an opening block,
  - unclosed or mismatched sections,
  - a warning when no `minimize`/`maximize` statement is present.
- Document outline for `Model`, sections, and `minimize`/`maximize`.
- Hover documentation for APMonitor keywords and functions.
- Autocomplete for APMonitor keywords and functions.
- Snippets:
  - `apm-model`
  - `apm-variables`
  - `apm-equations`
  - `apm-minimize`
  - `apm-maximize`
  - `apm-lp-template`
- Command **APMonitor: Run APMonitor Model** to run the active `.apm` file
  directly with the local APMonitor executable (`apm.exe` on Windows, `apm` on
  Linux/macOS) and display the results in the `APMonitor` Output panel.

The extension is generic for the APMonitor language: it is not tied to power
systems, oil refineries, or any specific project. Any `.apm` model with valid
syntax supported by the GEKKO/APMonitor solver can be run.

## Settings

- `apmonitor.apmPath`: path or command name of the APMonitor executable. When
  empty, the extension locates `apm.exe` inside the GEKKO package installed for
  `apmonitor.pythonPath`, then falls back to `apm` on `PATH`.
- `apmonitor.pythonPath`: Python command, default `python`. Used only to locate
  the APMonitor executable bundled with GEKKO when `apmonitor.apmPath` is empty.
- `apmonitor.showCodeLens`: show the "Run APMonitor Model" CodeLens
  at the top of `.apm` files, default `true`.
- `apmonitor.solver`:
  - `3` = IPOPT (default for continuous LP/NLP),
  - `1` = APOPT (for integer/MILP models).
  - If `3` is selected but the model contains APMonitor integer variables
    (`int_...`), the Run command automatically switches to APOPT (`1`).
- `apmonitor.imode`: APMonitor `IMODE` written to `model.dbs` as `APM.IMODE`,
  default `3`. Modes `1`-`3` are steady state (derivatives are zero), `4`-`6`
  are simultaneous dynamic (the whole horizon is solved together), and `7`-`9`
  are sequential dynamic (time steps are solved one after another):
  - `1` = SS: steady-state simulation (square problem),
  - `2` = MPU: steady-state model parameter update/estimation,
  - `3` = RTO: steady-state real-time optimization,
  - `4` = SIM: dynamic simulation, simultaneous,
  - `5` = EST: dynamic estimation (moving horizon), simultaneous,
  - `6` = CTL: dynamic control/optimization, simultaneous,
  - `7` = SQS: dynamic simulation, sequential,
  - `8` = SQE: dynamic estimation, sequential,
  - `9` = SQO: dynamic control/optimization, sequential.
  Simulation modes (`1`, `4`, `7`) require a square problem with no
  optimization degrees of freedom.

## Installing from VSIX

Run these commands from the extension project folder (the folder containing
`package.json`):

```powershell
cd vscode-apmonitor
npx.cmd --yes @vscode/vsce package --no-dependencies
code --install-extension .\apmonitor-language-0.3.6.vsix
```

On Windows PowerShell, `npx.cmd` avoids execution-policy issues with `npx.ps1`.
If `code` is not on PATH, use the full path to `code.cmd`, for example
`& "C:\Program Files\Microsoft VS Code\bin\code.cmd" --install-extension .\apmonitor-language-0.3.6.vsix`.

Alternatively, open VS Code, press `Ctrl+Shift+P`, choose **Extensions: Install
from VSIX...**, and select the `.vsix` file.

## Running a model

1. Open an `.apm` file.
2. Click the Run action in the editor Run menu, click the CodeLens
   **Run APMonitor Model**, or right-click and choose
   **Run APMonitor Model**.
3. Alternatively press `Ctrl+Shift+P` and choose **APMonitor: Run APMonitor Model**.
4. View the results in the **Output -> APMonitor** panel.

The extension copies the `.apm` file into a temporary working directory, writes
`model.dbs` with `APM.SOLVER` and `APM.IMODE`, runs the APMonitor executable, and
reads the results from `results.json`. Result keys follow the APMonitor output
naming, for example `model_name.x`.

## APMonitor documentation references

- Model file structure and model elements: https://apmonitor.com/wiki/index.php/Main/APM
- Equation operators, comments, and functions: https://apmonitor.com/wiki/index.php/Main/Equations
- Objective variables and `minimize`/`maximize`: https://apmonitor.com/wiki/index.php/Main/ObjectiveVariables
- APMonitor syntax highlighting reference: http://apmonitor.com/wiki/index.php/Main/SyntaxHighlighting

## Limitations

- This is not a full Language Server Protocol (LSP) implementation; diagnostics
  perform structural checks rather than a complete mathematical parser.
- Detailed solver and syntax validation is still performed by APMonitor/GEKKO
  when the model is run.
- Models that require additional CSV files or `File` blocks must have their
  supporting files in the same folder.
