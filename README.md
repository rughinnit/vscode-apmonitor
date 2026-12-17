# APMonitor Language Support for VS Code

A VS Code extension for writing and running APMonitor (`.apm`) model files.

The extension contributes an APMonitor file icon for `.apm` files and a single
Run action in the editor Run menu, the context menu, and a CodeLens at the top
of the file, similar to running a Python file.

## Features

- Case-insensitive syntax highlighting for `Model`, `Variables`, `Parameters`,
  `Constants`, `Equations`, `Intermediates`, `Connections`, `Objects`,
  `Compounds`, and `File` blocks, including their `End ...` markers.
- Comments with `!`, `%`, or `#`.
- `minimize` and `maximize` objective statements.
- APMonitor math functions: `abs`, `exp`, `log`, `log10`, `sqrt`, `sin`, `cos`,
  `tan`, `sinh`, `cosh`, `tanh`, `asin`, `acos`, `atan`, `erf`, `erfc`, and
  `sigmd`.
- Differential operator `$`, line continuation `&`, constraints, operators,
  numbers in scientific notation, arrays, and dotted object references.
- Folding and indentation for model and section blocks.
- Automatic closing of `(` `)` and `[` `]`.
- Structural diagnostics:
  - blocks that are not closed or are closed in the wrong order,
  - `End ...` lines without a matching opening block,
  - `Model` blocks nested inside another block or another `Model`,
  - a warning when a `File` block has no filename,
  - an error when an identifier starts with a reserved APMonitor keyword or
    function name such as `cos`, `exp`, `log`, `sin`, `minimize`, or `model`,
  - a warning when no `Equations` block is present,
  - an informational note when no `minimize`/`maximize` statement or
    objective variable prefix (`obj...` or `slk...`) is found.
- Document outline for named `Model` blocks, sections, `File` blocks with their
  filenames, and `minimize`/`maximize` statements.
- Hover documentation for block keywords, objectives, `As`, functions,
  differential variables `$x`, and the `int_`, `slk`, and `obj` prefixes.
- Autocomplete for block keywords, objective statements, `As`, and functions.
- Snippets:
  - `apm-model`
  - `apm-constants`
  - `apm-parameters`
  - `apm-variables`
  - `apm-equations`
  - `apm-intermediates`
  - `apm-connections`
  - `apm-objects`
  - `apm-compounds`
  - `apm-file`
  - `apm-minimize`
  - `apm-maximize`
  - `apm-lp-template`
  - `apm-dynamic-template`
  - `apm-integer-template`
- Command **APMonitor: Run APMonitor Model** to run the active `.apm` file
  directly with the local APMonitor executable (`apm.exe` on Windows, `apm` on
  Linux/macOS) and display the results in the `APMonitor` Output panel.

The extension is generic for the APMonitor language: it is not tied to power
systems, oil refineries, or any specific project. Any `.apm` model supported by
the local APMonitor executable can be run.

## APMonitor Language Notes

- APMonitor is case-insensitive; `Model`, `model`, and `MODEL` are equivalent.
- Comments start with `!`, `%`, or `#` and run to the end of the line.
- A file may contain an optional named `Model` block (`Model example` ...
  `End Model`), multiple model blocks, or top-level sections without `Model`.
- Sections can appear in any order and may be repeated:
  `Constants`, `Parameters`, `Variables`, `Equations`, `Intermediates`,
  `Connections`, `Objects`, `Compounds`, and `File`.
- `Constants`, `Parameters`, and `Variables` initialize sequentially; a value
  without an explicit initial value defaults to `1.0`.
- Variable and parameter bounds use `= value, > lower, < upper`, for example
  `z = 1.8 < 2.3 >= 0`. Less-than and less-than-or-equal bounds are treated
  equivalently, as are greater-than forms.
- Arrays use ranges such as `x[1:n]` or multidimensional brackets
  `p[1:10][1::5]`.
- Equations use open-equation form with `=`, `<`, `<=`, `>`, or `>=`.
  Differential states use `$x` on the left side, for example `tau * $x = -x + u`.
  Lines can be continued with `&`.
- `minimize` and `maximize` define the objective. APMonitor always minimizes
  internally, so `maximize z` is equivalent to `minimize -z` and the reported
  objective is in minimized form. Variables beginning with `obj` and slack
  variables beginning with `slk` are included in the objective function.
- Integer variables use the `int_` prefix, for example `int_x >= 0 <= 1` for a
  binary variable. Integer and mixed-integer problems require APOPT
  (`SOLVER=1`).
- `Intermediates` are explicit calculations evaluated top-to-bottom before
  equation residuals. Define an intermediate before using it; comma-separated
  bounds add clipping.
- `Objects` instantiate library objects with `name = ObjectType` or
  `object.child As object.parent`. Use `Connections` to merge object fields
  with model variables; the wildcard `*` connects matching fields.
- `File filename ... End File` writes an inline file (for example `apopt.opt`
  or CSV data) when the model is compiled. Its contents are not parsed as
  APMonitor structure.
- `Compounds` lists chemical species by name, CAS number, or formula for thermo
  objects; the section is optional.
- CSV input data uses the same base name as the model file, for example
  `tank.apm` reads `tank.csv`.

## Settings

- `apmonitor.apmPath`: path or command name of the APMonitor executable. When
  empty, the extension locates `apm.exe` inside the GEKKO package installed for
  `apmonitor.pythonPath`, then falls back to `apm` on `PATH`.
- `apmonitor.pythonPath`: Python command, default `python`. Used only to locate
  the APMonitor executable bundled with GEKKO when `apmonitor.apmPath` is empty.
- `apmonitor.showCodeLens`: show the "Run APMonitor Model" CodeLens at the top
  of `.apm` files, default `true`.
- `apmonitor.solver`: solver written to `model.dbs` as `APM.SOLVER`:
  - `3` = IPOPT (default for continuous LP/NLP),
  - `1` = APOPT (supports integer/MILP/MINLP models),
  - `2` = BPOPT (free NLP solver),
  - `0` = benchmark all available solvers.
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
code --install-extension .\apmonitor-language-0.4.0.vsix
```

On Windows PowerShell, `npx.cmd` avoids execution-policy issues with `npx.ps1`.
If `code` is not on PATH, use the full path to `code.cmd`, for example
`& "C:\Program Files\Microsoft VS Code\bin\code.cmd" --install-extension .\apmonitor-language-0.4.0.vsix`.

Alternatively, open VS Code, press `Ctrl+Shift+P`, choose **Extensions: Install
from VSIX...**, and select the `.vsix` file.

## Running a model

1. Open an `.apm` file.
2. Click the Run action in the editor Run menu, click the CodeLens
   **Run APMonitor Model**, or right-click and choose
   **Run APMonitor Model**.
3. Alternatively press `Ctrl+Shift+P` and choose **APMonitor: Run APMonitor Model**.
4. View the results in the **Output -> APMonitor** panel.

The extension copies the `.apm` file into a temporary working directory using
the original base name, copies a matching `<base>.csv` when present, writes
`<base>.dbs` with `APM.SOLVER` and `APM.IMODE`, runs the APMonitor executable,
and reads the results from `results.json` and `options.json`. Inline `File`
blocks are compiled by APMonitor itself. On failure, the solver output and an
`infeasibilities.txt` report (when produced) are shown in the Output panel.

For dynamic models set `apmonitor.imode` to `4`, `5`, `6`, `7`, `8`, or `9` as
appropriate. For steady-state models keep the default `3` (optimization) or use
`1`/`2` for simulation/estimation.

## APMonitor documentation references

- Model file structure and model elements: https://apmonitor.com/wiki/index.php/Main/APM
- Model structure and degrees of freedom: https://apmonitor.com/wiki/index.php/Main/ModelStructure
- Equations, operators, comments, and functions: https://apmonitor.com/wiki/index.php/Main/Equations
- Constants and parameters: https://apmonitor.com/wiki/index.php/Main/Constants and https://apmonitor.com/wiki/index.php/Main/Parameters
- Variables, constraints, and differential variables: https://apmonitor.com/wiki/index.php/Main/Variables and https://apmonitor.com/wiki/index.php/Main/VariableConstraints
- Arrays: https://apmonitor.com/wiki/index.php/Main/Arrays
- Objective variables and `minimize`/`maximize`: https://apmonitor.com/wiki/index.php/Main/ObjectiveVariables
- Slack variables: https://apmonitor.com/wiki/index.php/Main/SlackVariables
- Integer and binary variables: https://apmonitor.com/wiki/index.php/Main/IntegerBinaryVariables
- Intermediates: https://apmonitor.com/wiki/index.php/Main/Intermediates
- Connections and objects: https://apmonitor.com/wiki/index.php/Main/Connections and https://apmonitor.com/wiki/index.php/Main/Objects
- Compounds: https://apmonitor.com/wiki/index.php/Main/Compounds
- Files and CSV data: https://apmonitor.com/wiki/index.php/Main/Files and https://apmonitor.com/wiki/index.php/Main/CSV
- Application modes and `IMODE`: https://apmonitor.com/wiki/index.php/Main/OptionApmImode and https://apmonitor.com/wiki/index.php/Main/Modes
- Solver selection: https://apmonitor.com/wiki/index.php/Main/OptionApmSolver
- Command line interface: https://apmonitor.com/wiki/index.php/Main/CommandLine
- Syntax highlighting reference: https://apmonitor.com/wiki/index.php/Main/SyntaxHighlighting

## Limitations

- This is not a full Language Server Protocol (LSP) implementation; diagnostics
  perform structural checks rather than a complete mathematical parser.
- Detailed solver and syntax validation is still performed by the APMonitor
  executable when the model is run.
- The runner copies only the matching `<base>.csv` data file. Models that
  require other external files should use inline `File` blocks or place support
  files where the model can access them.
