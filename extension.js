const vscode = require("vscode");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const SECTION_NAMES = [
  "Variables",
  "Parameters",
  "Constants",
  "Equations",
  "Intermediates",
  "Connections",
  "Objects",
  "Compounds",
  "File"
];

const BLOCK_NAMES = ["Model", ...SECTION_NAMES];

const OBJECTIVE_RE = /\b(minimize|maximize)\b/i;

const RESERVED_PREFIXES = [
  "minimize", "maximize", "model", "sigmd", "erfc", "log10",
  "sqrt", "sinh", "cosh", "tanh", "asin", "acos", "atan", "erf",
  "abs", "exp", "log", "sin", "cos", "tan"
].sort((a, b) => b.length - a.length);

const COMPLETION_WORDS = [
  ["Model", "Start an APMonitor model block (optional name)"],
  ["End Model", "Close the current model block"],
  ["Variables", "Decision variable and state block"],
  ["End Variables", "Close Variables block"],
  ["Parameters", "Parameter block (fixed values, FVs, MVs)"],
  ["End Parameters", "Close Parameters block"],
  ["Constants", "Constant block"],
  ["End Constants", "Close Constants block"],
  ["Equations", "Equation, constraint, and objective block"],
  ["End Equations", "Close Equations block"],
  ["Intermediates", "Intermediate variable block"],
  ["End Intermediates", "Close Intermediates block"],
  ["Connections", "Variable and object connection block"],
  ["End Connections", "Close Connections block"],
  ["Objects", "Object instance block"],
  ["End Objects", "Close Objects block"],
  ["Compounds", "Chemical compound block"],
  ["End Compounds", "Close Compounds block"],
  ["File", "Inline output file block (for example File apopt.opt)"],
  ["End File", "Close File block"],
  ["minimize", "Objective statement (minimized form)"],
  ["maximize", "Objective statement (negated internally)"],
  ["As", "Object instance keyword in Objects block"],
  ["abs", "Absolute value function"],
  ["exp", "Exponential function"],
  ["log", "Natural logarithm"],
  ["log10", "Base-10 logarithm"],
  ["sqrt", "Square root"],
  ["sin", "Sine (radians)"],
  ["cos", "Cosine (radians)"],
  ["tan", "Tangent (radians)"],
  ["sinh", "Hyperbolic sine"],
  ["cosh", "Hyperbolic cosine"],
  ["tanh", "Hyperbolic tangent"],
  ["asin", "Arcsine (result in radians)"],
  ["acos", "Arccosine (result in radians)"],
  ["atan", "Arctangent (result in radians)"],
  ["erf", "Error function"],
  ["erfc", "Complementary error function"],
  ["sigmd", "Sigmoid function"]
];

const HOVER_INFO = {
  model: "**Model [name]** - starts an optional model block closed by `End Model`. A file can contain multiple model blocks, or omit `Model` and use sections directly. APMonitor keywords are case-insensitive.",
  constants: "**Constants** - fixed values that the solver does not change. They are initialized top-to-bottom; a constant without a value defaults to `1.0`. Constants do not add degrees of freedom.",
  parameters: "**Parameters** - model inputs, fixed constants, or measurements. They default to `1.0`, are initialized top-to-bottom, and can be promoted to FV or MV decision variables.",
  variables: "**Variables** - values calculated by the solver. They default to `1.0`; bounds use `= value, > lower, < upper` and arrays use ranges such as `x[1:n]`.",
  equations: "**Equations** - open-equation equality and inequality constraints. Multiple sections are allowed; derivatives use `$x` and a line can continue with `&`.",
  intermediates: "**Intermediates** - explicit calculations evaluated before equation residuals, top-to-bottom. Define each intermediate before use; comma-separated bounds add clipping.",
  connections: "**Connections** - merges variables or objects. Wildcard `*` connects matching fields; the variable on the left side remains the principal variable.",
  objects: "**Objects** - instantiates built-in objects with `name = ObjectType` or `object.child As object.parent`. Connect object fields to model variables in `Connections`.",
  compounds: "**Compounds** - declares chemical species by name, CAS number, or formula for thermo objects. The section is optional.",
  file: "**File filename** - writes an inline file such as `apopt.opt` or `b_x.csv` when the model is compiled. Content is written verbatim until `End File`.",
  minimize: "**minimize** - objective statement. APMonitor always minimizes internally; a `maximize` statement is converted to minimizing its negative, and the reported objective is in minimized form.",
  maximize: "**maximize** - maximizes the expression by minimizing its negative. The objective reported by APMonitor is therefore in minimized form. Multiple objective contributions are summed.",
  as: "**As** - object instance keyword used in the `Objects` section, for example `exchanger As Vessel`.",
  end: "**End ...** - closes a block. Blocks such as `Equations` and `Connections` can appear multiple times in a model file.",
  differential: "**$x** - differential operator. It marks a variable as a differential state in dynamic modes (`IMODE` 4-9); steady-state modes (`IMODE` 1-3) set derivatives to zero.",
  int: "**int_...** - APMonitor integer variable prefix. Use bounds such as `int_x >= 0 <= 1` for binary variables; integer problems require APOPT (`SOLVER=1`).",
  slk: "**slk...** - slack variable prefix. Variables beginning with `slk` have a lower bound of zero and are included in the objective function.",
  obj: "**obj...** - objective variable prefix. Variables whose names begin with `obj` are summed into the objective function (APMonitor minimizes the sum internally).",
  abs: "**abs(x)** - absolute value.",
  exp: "**exp(x)** - exponential.",
  log: "**log(x)** - natural logarithm.",
  log10: "**log10(x)** - base-10 logarithm.",
  sqrt: "**sqrt(x)** - square root.",
  sin: "**sin(x)** - sine; angle in radians.",
  cos: "**cos(x)** - cosine; angle in radians.",
  tan: "**tan(x)** - tangent; angle in radians.",
  sinh: "**sinh(x)** - hyperbolic sine.",
  cosh: "**cosh(x)** - hyperbolic cosine.",
  tanh: "**tanh(x)** - hyperbolic tangent.",
  asin: "**asin(x)** - arcsine; result in radians.",
  acos: "**acos(x)** - arccosine; result in radians.",
  atan: "**atan(x)** - arctangent; result in radians.",
  erf: "**erf(x)** - error function.",
  erfc: "**erfc(x)** - complementary error function.",
  sigmd: "**sigmd(x)** - sigmoid function."
};

function stripComment(line) {
  // APMonitor documentation: comments start with !, %, or #.
  const match = line.match(/[!%#]/);
  return match ? line.slice(0, match.index) : line;
}

function validateText(text) {
  const diagnostics = [];
  const lines = text.split(/\r?\n/);
  const stack = [];
  let hasEquations = false;
  let hasObjective = false;
  let hasObjectiveVariable = false;

  const add = (line, startCol, endCol, message, severity) => {
    const lineIndex = Math.max(0, Math.min(line, Math.max(0, lines.length - 1)));
    const length = lines[lineIndex] ? lines[lineIndex].length : 0;
    const from = Math.max(0, Math.min(startCol, length));
    const to = Math.max(from + 1, Math.min(endCol, Math.max(length, 1)));
    diagnostics.push({
      line: lineIndex,
      from,
      to,
      message,
      severity
    });
  };

  for (let i = 0; i < lines.length; i++) {
    const clean = stripComment(lines[i]).trim();
    if (!clean) continue;

    const current = stack.length ? stack[stack.length - 1] : null;

    // File blocks contain verbatim file content; only End File is structural.
    if (current && current.type === "File") {
      if (/^End\s+File\b/i.test(clean)) {
        stack.pop();
      }
      continue;
    }

    const endMatch = clean.match(/^End\s+([A-Za-z]+)\b/i);
    if (endMatch) {
      const canonical = BLOCK_NAMES.find((name) => name.toLowerCase() === endMatch[1].toLowerCase());
      if (!canonical) {
        add(i, 0, lines[i].length, `Unknown End block "${endMatch[1]}".`, vscode.DiagnosticSeverity.Error);
        continue;
      }
      if (!current) {
        add(i, 0, lines[i].length, `Found End ${canonical} without an opening ${canonical} block.`, vscode.DiagnosticSeverity.Error);
        continue;
      }
      if (current.type !== canonical) {
        add(i, 0, lines[i].length,
          `End ${canonical} does not match the open block (${current.type}).`,
          vscode.DiagnosticSeverity.Error);
        const matchIndex = stack.map((block) => block.type).lastIndexOf(canonical);
        if (matchIndex >= 0) {
          stack.splice(matchIndex);
        }
        continue;
      }
      stack.pop();
      continue;
    }

    if (/^Model\b/i.test(clean)) {
      if (current && current.type !== "Model") {
        add(i, 0, lines[i].length,
          `Block ${current.type} was not closed before Model.`,
          vscode.DiagnosticSeverity.Error);
        stack.pop();
      } else if (current && current.type === "Model") {
        add(i, 0, lines[i].length,
          "Model block cannot start inside another Model block.",
          vscode.DiagnosticSeverity.Error);
      }
      stack.push({ type: "Model", line: i });
      continue;
    }

    const sectionMatch = clean.match(/^([A-Za-z]+)\b/);
    if (sectionMatch) {
      const canonical = SECTION_NAMES.find((name) => name.toLowerCase() === sectionMatch[1].toLowerCase());
      if (canonical) {
        if (current && current.type !== "Model") {
          add(i, 0, lines[i].length,
            `Block ${current.type} was not closed before ${canonical}.`,
            vscode.DiagnosticSeverity.Error);
          stack.pop();
        }
        if (canonical === "File") {
          const fileName = clean.replace(/^File\b/i, "").trim();
          if (!fileName) {
            add(i, 0, lines[i].length,
              "File block has no filename; expected a declaration such as `File apopt.opt`.",
              vscode.DiagnosticSeverity.Warning);
          }
        }
        stack.push({ type: canonical, line: i });
        if (canonical === "Equations") hasEquations = true;
        continue;
      }
    }

    const section = stack.length ? stack[stack.length - 1].type : null;

    if (section === "Equations" && OBJECTIVE_RE.test(clean)) {
      hasObjective = true;
    }

    if (section === "Constants" || section === "Parameters" || section === "Variables" || section === "Intermediates") {
      const declMatch = clean.match(/^([A-Za-z_][A-Za-z0-9_]*)\b/);
      if (declMatch) {
        const name = declMatch[1];
        const lower = name.toLowerCase();
        if (section === "Variables" && (lower.startsWith("obj") || lower.startsWith("slk"))) {
          hasObjectiveVariable = true;
        }
        const reserved = RESERVED_PREFIXES.find((prefix) => lower.startsWith(prefix));
        if (reserved) {
          add(i, 0, name.length,
            `Identifier "${name}" starts with reserved APMonitor keyword "${reserved}" and will fail to parse. Rename it.`,
            vscode.DiagnosticSeverity.Error);
        }
      }
    }
  }

  for (const block of stack) {
    add(block.line, 0, lines[block.line] ? lines[block.line].length : 1,
      `Block ${block.type} is not closed.`,
      vscode.DiagnosticSeverity.Error);
  }

  if (!hasEquations) {
    add(0, 0, 1, "No Equations block found.", vscode.DiagnosticSeverity.Warning);
  } else if (!hasObjective && !hasObjectiveVariable) {
    add(0, 0, 1,
      "No minimize/maximize statement or objective variable (obj.../slk...) found; the model will run without an explicit optimization objective.",
      vscode.DiagnosticSeverity.Information);
  }

  return diagnostics;
}

function makeDiagnostics(document, rawDiagnostics) {
  return rawDiagnostics.map((d) => {
    const range = new vscode.Range(d.line, d.from, d.line, d.to);
    const diag = new vscode.Diagnostic(range, d.message, d.severity);
    diag.source = "APMonitor";
    return diag;
  });
}

function provideSymbols(document) {
  const symbols = [];
  const lines = document.getText().split(/\r?\n/);
  let inFile = false;

  for (let i = 0; i < lines.length; i++) {
    const clean = stripComment(lines[i]).trim();
    if (!clean) continue;

    if (inFile) {
      if (/^End\s+File\b/i.test(clean)) inFile = false;
      continue;
    }

    const modelMatch = clean.match(/^Model\b(.*)$/i);
    const endModelMatch = /^End\s+Model\b/i.test(clean);
    const sectionMatch = clean.match(/^(Variables|Parameters|Constants|Equations|Intermediates|Connections|Objects|Compounds|File)\b(.*)$/i);
    const objectiveMatch = clean.match(/^(minimize|maximize)\b/i);
    let name = null;
    let detail = "";
    let kind = vscode.SymbolKind.Namespace;

    if (modelMatch && !endModelMatch) {
      const modelName = modelMatch[1].trim();
      name = modelName || "Model";
      kind = vscode.SymbolKind.Namespace;
    } else if (sectionMatch && !/^End\s+/i.test(clean)) {
      const canonical = SECTION_NAMES.find((item) => item.toLowerCase() === sectionMatch[1].toLowerCase()) || sectionMatch[1];
      const rest = (sectionMatch[2] || "").trim();
      if (canonical === "File") {
        name = "File";
        detail = rest;
        inFile = true;
      } else {
        name = canonical;
      }
      kind = vscode.SymbolKind.Struct;
    } else if (objectiveMatch) {
      name = objectiveMatch[1].toLowerCase();
      kind = vscode.SymbolKind.Function;
    }

    if (!name) continue;
    const range = new vscode.Range(i, 0, i, Math.max(1, lines[i].length));
    const symbol = new vscode.DocumentSymbol(name, detail, kind, range, range);
    symbols.push(symbol);
  }
  return symbols;
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function findApmExecutable(pythonPath) {
  const configured = vscode.workspace.getConfiguration("apmonitor").get("apmPath", "").trim();
  if (configured) {
    return { executable: configured, source: "apmonitor.apmPath" };
  }

  const script = [
    "import os, sys, platform",
    "try:",
    "    import gekko",
    "except Exception:",
    "    raise SystemExit(1)",
    "base = os.path.join(os.path.dirname(gekko.__file__), 'bin')",
    "if sys.platform.startswith('win'):",
    "    name = 'apm.exe'",
    "elif sys.platform == 'darwin':",
    "    name = 'apm_mac'",
    "else:",
    "    machine = platform.machine().lower()",
    "    if machine in ('aarch64', 'arm64'):",
    "        name = 'apm_aarch64'",
    "    elif machine.startswith('arm'):",
    "        name = 'apm_arm'",
    "    else:",
    "        name = 'apm'",
    "candidate = os.path.join(base, name)",
    "if os.path.exists(candidate):",
    "    print(candidate)",
    "else:",
    "    raise SystemExit(1)"
  ].join("\n");

  try {
    const detected = await runProcess(pythonPath, ["-c", script]);
    const candidate = detected.stdout.split(/\r?\n/).map((line) => line.trim()).find(Boolean);
    if (detected.code === 0 && candidate) {
      return { executable: candidate, source: "GEKKO package" };
    }
  } catch (err) {
    // Fall through to the PATH lookup below.
  }

  return { executable: process.platform === "win32" ? "apm.exe" : "apm", source: "PATH" };
}

function runApmModel(filePath, apmExecutable, solver, imode) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "apmonitor-"));
  const sourceDir = path.dirname(filePath);
  const rawBaseName = path.basename(filePath, path.extname(filePath));
  const modelName = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(rawBaseName) ? rawBaseName : "model";
  const modelFile = `${modelName}.apm`;
  const dbsFile = `${modelName}.dbs`;

  return (async () => {
    try {
      const modelText = fs.readFileSync(filePath, "utf8");
      fs.writeFileSync(path.join(workDir, modelFile), modelText, "utf8");
      fs.writeFileSync(path.join(workDir, dbsFile), `APM.SOLVER = ${solver}\nAPM.IMODE = ${imode}\n`, "utf8");

      // APMonitor reads <model>.csv when CSV data is present.
      const sourceCsv = path.join(sourceDir, `${rawBaseName}.csv`);
      if (fs.existsSync(sourceCsv)) {
        fs.copyFileSync(sourceCsv, path.join(workDir, `${modelName}.csv`));
      }

      let runResult;
      try {
        runResult = await runProcess(apmExecutable, [modelName], { cwd: workDir });
      } catch (err) {
        throw new Error(`Could not start APMonitor executable "${apmExecutable}": ${err.message}. Set apmonitor.apmPath or install GEKKO.`);
      }
      const { code, stdout, stderr } = runResult;

      let optionsData = {};
      const optionsPath = path.join(workDir, "options.json");
      if (fs.existsSync(optionsPath)) {
        try {
          optionsData = JSON.parse(fs.readFileSync(optionsPath, "utf8"));
        } catch (err) {
          optionsData = {};
        }
      }

      const resultsPath = path.join(workDir, "results.json");
      let results = {};
      if (fs.existsSync(resultsPath)) {
        try {
          results = JSON.parse(fs.readFileSync(resultsPath, "utf8"));
        } catch (err) {
          results = {};
        }
      }

      const apm = optionsData && optionsData.APM ? optionsData.APM : {};
      const appstatus = typeof apm.APPSTATUS === "number" ? apm.APPSTATUS : undefined;
      const objective = typeof apm.OBJFCNVAL === "number" ? apm.OBJFCNVAL : undefined;

      const errorIndex = stdout.indexOf("@error");
      if (errorIndex >= 0 || appstatus !== 1) {
        let detail = errorIndex >= 0
          ? stdout.slice(errorIndex).trim()
          : (stdout.trim() || stderr.trim() || `APMonitor exited with code ${code}`);
        const infeasibilitiesPath = path.join(workDir, "infeasibilities.txt");
        if (fs.existsSync(infeasibilitiesPath)) {
          try {
            const report = fs.readFileSync(infeasibilitiesPath, "utf8").trim();
            if (report) {
              detail += `\\n\\ninfeasibilities.txt:\\n${report.slice(0, 6000)}`;
            }
          } catch (err) {
            // Include only the solver message when the report cannot be read.
          }
        }
        throw new Error(detail);
      }

      return { appstatus, objective, results };
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  })();
}

async function runCurrentModel(output) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || (editor.document.languageId !== "apmonitor" && path.extname(editor.document.fileName).toLowerCase() !== ".apm")) {
    vscode.window.showErrorMessage("Open and activate an .apm file first.");
    return;
  }
  const document = editor.document;
  if (document.isUntitled) {
    vscode.window.showErrorMessage("Save the .apm file before running the model.");
    return;
  }
  if (document.isDirty) {
    await document.save();
  }
  const config = vscode.workspace.getConfiguration("apmonitor");
  const pythonPath = config.get("pythonPath", "python");
  const rawSolver = Number(config.get("solver", 3));
  const configuredSolver = [0, 1, 2, 3].includes(rawSolver) ? rawSolver : 3;
  const configuredImode = Number(config.get("imode", 3));
  const imode = Number.isInteger(configuredImode) && configuredImode >= 1 && configuredImode <= 9
    ? configuredImode
    : 3;
  // APMonitor marks integer variables with the int_ prefix. IPOPT does not
  // enforce integrality, so select APOPT automatically when the model contains them.
  const activeText = document.getText().split(/\r?\n/).map(stripComment).join("\n");
  const hasIntegerVariables = /\bint_[A-Za-z0-9_]*\b/i.test(activeText);
  const solver = (configuredSolver === 3 && hasIntegerVariables) ? 1 : configuredSolver;
  const solverNote = (configuredSolver === 3 && hasIntegerVariables)
    ? "1 = APOPT (automatic because the model contains int_ variables)"
    : String(solver);

  await vscode.window.withProgress({
    location: vscode.ProgressLocation.Notification,
    title: "Running APMonitor model...",
    cancellable: false
  }, async () => {
    try {
      const apmInfo = await findApmExecutable(pythonPath);
      const result = await runApmModel(document.fileName, apmInfo.executable, solver, imode);
      output.show(true);
      output.appendLine(`File       : ${document.fileName}`);
      output.appendLine(`Executable : ${apmInfo.executable} (${apmInfo.source})`);
      output.appendLine(`Solver     : ${solverNote}`);
      output.appendLine(`IMODE      : ${imode}`);
      output.appendLine(`Status     : ${result.appstatus === 1 ? "success" : `code ${result.appstatus}`}`);
      output.appendLine(`Objective  : ${result.objective}`);
      output.appendLine("Variable results:");
      for (const [key, value] of Object.entries(result.results || {})) {
        if (key === "time") continue;
        output.appendLine(`  ${key} = ${JSON.stringify(value)}`);
      }
      output.appendLine("");
    } catch (err) {
      output.show(true);
      output.appendLine("Failed to run model:");
      output.appendLine(String(err && err.message ? err.message : err));
      vscode.window.showErrorMessage("APMonitor model failed to run. See the 'APMonitor' Output panel.");
    }
  });
}

function activate(context) {
  const diagnostics = vscode.languages.createDiagnosticCollection("apmonitor");
  const output = vscode.window.createOutputChannel("APMonitor");

  const refresh = (document) => {
    if (!document || document.languageId !== "apmonitor") return;
    const raw = validateText(document.getText(), document.lineCount);
    diagnostics.set(document.uri, makeDiagnostics(document, raw));
  };

  context.subscriptions.push(diagnostics, output);
  context.subscriptions.push(vscode.workspace.onDidOpenTextDocument(refresh));
  context.subscriptions.push(vscode.workspace.onDidChangeTextDocument((event) => refresh(event.document)));
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument((document) => diagnostics.delete(document.uri)));
  for (const document of vscode.workspace.textDocuments) refresh(document);

  context.subscriptions.push(vscode.languages.registerDocumentSymbolProvider("apmonitor", {
    provideDocumentSymbols(document) {
      return provideSymbols(document);
    }
  }));

  context.subscriptions.push(vscode.languages.registerCodeLensProvider("apmonitor", {
    provideCodeLenses(document) {
      if (document.languageId !== "apmonitor") return [];
      const enabled = vscode.workspace.getConfiguration("apmonitor").get("showCodeLens", true);
      if (!enabled) return [];
      return [new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), {
        title: "Run APMonitor Model",
        command: "apmonitor.runModel"
      })];
    }
  }));

  context.subscriptions.push(vscode.languages.registerCompletionItemProvider("apmonitor", {
    provideCompletionItems() {
      return COMPLETION_WORDS.map(([label, detail]) => {
        const item = new vscode.CompletionItem(label, vscode.CompletionItemKind.Keyword);
        item.detail = detail;
        return item;
      });
    }
  }, " ", "\n", "("));

  context.subscriptions.push(vscode.languages.registerHoverProvider("apmonitor", {
    provideHover(document, position) {
      const range = document.getWordRangeAtPosition(position, /\$?[A-Za-z_][A-Za-z0-9_]*/);
      if (!range) return undefined;
      const token = document.getText(range);
      const lower = token.toLowerCase();
      let info = HOVER_INFO[lower];
      if (!info && token.startsWith("$")) {
        info = HOVER_INFO.differential;
      } else if (!info && lower.startsWith("int_")) {
        info = HOVER_INFO.int;
      } else if (!info && lower.startsWith("slk")) {
        info = HOVER_INFO.slk;
      } else if (!info && lower.startsWith("obj")) {
        info = HOVER_INFO.obj;
      }
      if (!info) return undefined;
      return new vscode.Hover(new vscode.MarkdownString(info), range);
    }
  }));

  context.subscriptions.push(vscode.commands.registerCommand("apmonitor.runModel", () => runCurrentModel(output)));
}

function deactivate() {}

module.exports = { activate, deactivate, validateText };
