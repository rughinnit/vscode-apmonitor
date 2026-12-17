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

const OBJECTIVE_RE = /\b(minimize|maximize)\b/i;

const COMPLETION_WORDS = [
  ["Model", "Open the APMonitor model block"],
  ["End Model", "Close the model block"],
  ["Variables", "Decision variable block"],
  ["End Variables", "Close Variables block"],
  ["Parameters", "Parameter block"],
  ["End Parameters", "Close Parameters block"],
  ["Constants", "Constant block"],
  ["End Constants", "Close Constants block"],
  ["Equations", "Equation and constraint block"],
  ["End Equations", "Close Equations block"],
  ["Intermediates", "Intermediate variable block"],
  ["End Intermediates", "Close Intermediates block"],
  ["Connections", "APMonitor Connections block"],
  ["End Connections", "Close Connections block"],
  ["Objects", "APMonitor Objects block"],
  ["End Objects", "Close Objects block"],
  ["Compounds", "APMonitor Compounds block"],
  ["End Compounds", "Close Compounds block"],
  ["File", "APMonitor File block"],
  ["End File", "Close File block"],
  ["minimize", "Minimize objective function"],
  ["maximize", "Maximize objective function"],
  ["abs", "Absolute value function"],
  ["exp", "Exponential function"],
  ["log", "Natural logarithm"],
  ["log10", "Base-10 logarithm"],
  ["sqrt", "Square root"],
  ["sin", "Sine"],
  ["cos", "Cosine"],
  ["tan", "Tangent"],
  ["sinh", "Hyperbolic sine"],
  ["cosh", "Hyperbolic cosine"],
  ["tanh", "Hyperbolic tangent"],
  ["asin", "Arcsine"],
  ["acos", "Arccosine"],
  ["atan", "Arctangent"],
  ["erf", "Error function"],
  ["erfc", "Complementary error function"],
  ["sigmd", "Sigmoid function"]
];

const HOVER_INFO = {
  model: "**Model** - opens an APMonitor model block.",
  variables: "**Variables** - declares the variables solved by the optimizer; for example `x >= 0`.",
  parameters: "**Parameters** - declares model parameters or constants.",
  constants: "**Constants** - declares constants that the solver does not change.",
  equations: "**Equations** - contains equations, constraints, and `minimize`/`maximize` statements.",
  intermediates: "**Intermediates** - explicit expressions evaluated from variables or parameters.",
  connections: "**Connections** - connects variables between objects.",
  objects: "**Objects** - defines model objects.",
  compounds: "**Compounds** - lists compounds by name, CAS number, or formula.",
  file: "**File** - section for reading/writing CSV files or options.",
  minimize: "**minimize** - asks the solver to minimize the objective function.",
  maximize: "**maximize** - asks the solver to maximize the objective function.",
  end: "**End ...** - closes an APMonitor block.",
  abs: "**abs(x)** - absolute value.",
  exp: "**exp(x)** - exponential.",
  log: "**log(x)** - natural logarithm.",
  log10: "**log10(x)** - base-10 logarithm.",
  sqrt: "**sqrt(x)** - square root.",
  sin: "**sin(x)** - sine, angle in radians.",
  cos: "**cos(x)** - cosine, angle in radians.",
  tan: "**tan(x)** - tangent, angle in radians.",
  asin: "**asin(x)** - arcsine, result in radians.",
  acos: "**acos(x)** - arccosine, result in radians.",
  atan: "**atan(x)** - arctangent, result in radians.",
  erf: "**erf(x)** - error function.",
  erfc: "**erfc(x)** - complementary error function.",
  sigmd: "**sigmd(x)** - sigmoid function."
};

function stripComment(line) {
  // APMonitor documentation: comments start with !, %, or #.
  const match = line.match(/[!%#]/);
  return match ? line.slice(0, match.index) : line;
}

function validateText(text, lineCount) {
  const diagnostics = [];
  const lines = text.split(/\r?\n/);
  let modelLine = -1;
  let endModelLine = -1;
  let openSection = null;
  let openSectionLine = -1;
  let hasModel = false;
  let hasEquations = false;
  let hasObjective = false;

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

    if (/^Model\b/i.test(clean)) {
      hasModel = true;
      if (modelLine >= 0) {
        add(i, 0, lines[i].length, "Found a second Model block; a file should usually contain one Model.", vscode.DiagnosticSeverity.Warning);
      } else {
        modelLine = i;
      }
      continue;
    }

    if (/^End\s+Model\b/i.test(clean)) {
      if (modelLine < 0) {
        add(i, 0, lines[i].length, "Found End Model without an opening Model.", vscode.DiagnosticSeverity.Error);
      } else if (endModelLine < 0) {
        endModelLine = i;
      }
      continue;
    }

    const sectionMatch = clean.match(/^([A-Za-z]+)\b/);
    if (sectionMatch) {
      const word = sectionMatch[1].toLowerCase();
      const canonical = SECTION_NAMES.find((name) => name.toLowerCase() === word);
      if (canonical && !/^End\s+/i.test(clean)) {
        if (openSection) {
          add(i, 0, lines[i].length,
            `Block ${openSection} was not closed before ${canonical}.`,
            vscode.DiagnosticSeverity.Error);
        }
        openSection = canonical;
        openSectionLine = i;
        if (canonical === "Equations") hasEquations = true;
        continue;
      }
    }

    const endSectionMatch = clean.match(/^End\s+([A-Za-z]+)\b/i);
    if (endSectionMatch) {
      const found = SECTION_NAMES.find((name) => name.toLowerCase() === endSectionMatch[1].toLowerCase());
      if (found) {
        if (!openSection) {
          add(i, 0, lines[i].length, `Found End ${found} without an opening ${found} block.`, vscode.DiagnosticSeverity.Error);
        } else if (openSection.toLowerCase() !== found.toLowerCase()) {
          add(i, 0, lines[i].length,
            `End ${found} does not match the open block (${openSection}).`,
            vscode.DiagnosticSeverity.Error);
        } else {
          openSection = null;
          openSectionLine = -1;
        }
        continue;
      }
    }

    if (openSection === "Equations" && OBJECTIVE_RE.test(clean)) {
      hasObjective = true;
    }
  }

  if (hasModel && modelLine < 0) {
    add(0, 0, 1, "The file contains Model, but no opening Model line was found.", vscode.DiagnosticSeverity.Error);
  }
  if (!hasModel) {
    add(0, 0, 1, "No Model ... End Model block found.", vscode.DiagnosticSeverity.Warning);
  }
  if (modelLine >= 0 && endModelLine < 0) {
    add(modelLine, 0, lines[modelLine].length, "Model is not closed with End Model.", vscode.DiagnosticSeverity.Error);
  }
  if (openSection) {
    add(openSectionLine, 0, lines[openSectionLine] ? lines[openSectionLine].length : 1,
      `Block ${openSection} is not closed.`, vscode.DiagnosticSeverity.Error);
  }
  if (!hasEquations) {
    add(Math.max(0, modelLine), 0, 1, "No Equations block found.", vscode.DiagnosticSeverity.Warning);
  } else if (!hasObjective) {
    add(Math.max(0, modelLine), 0, 1,
      "No minimize/maximize statement found; the model will be treated as an equation simulation rather than an optimization.",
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
  for (let i = 0; i < lines.length; i++) {
    const clean = stripComment(lines[i]).trim();
    if (!clean) continue;
    const modelMatch = clean.match(/^Model\b/i);
    const sectionMatch = clean.match(/^(Variables|Parameters|Constants|Equations|Intermediates|Connections|Objects|Compounds|File)\b/i);
    const objectiveMatch = clean.match(/^(minimize|maximize)\b/i);
    let name = null;
    let kind = vscode.SymbolKind.Namespace;
    if (modelMatch) {
      name = "Model";
      kind = vscode.SymbolKind.Namespace;
    } else if (sectionMatch && !/^End\s+/i.test(clean)) {
      name = sectionMatch[1];
      kind = vscode.SymbolKind.Struct;
    } else if (objectiveMatch) {
      name = objectiveMatch[1];
      kind = vscode.SymbolKind.Function;
    }
    if (!name) continue;
    const range = new vscode.Range(i, 0, i, Math.max(1, lines[i].length));
    const symbol = new vscode.DocumentSymbol(name, "", kind, range, range);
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
  const modelName = "model";
  const modelFile = `${modelName}.apm`;
  const dbsFile = `${modelName}.dbs`;

  return (async () => {
    try {
      const modelText = fs.readFileSync(filePath, "utf8");
      fs.writeFileSync(path.join(workDir, modelFile), modelText, "utf8");
      fs.writeFileSync(path.join(workDir, dbsFile), `APM.SOLVER = ${solver}\nAPM.IMODE = ${imode}\n`, "utf8");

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
        const detail = errorIndex >= 0
          ? stdout.slice(errorIndex).trim()
          : (stdout.trim() || stderr.trim() || `APMonitor exited with code ${code}`);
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
  const configuredSolver = config.get("solver", 3);
  const configuredImode = Number(config.get("imode", 3));
  const imode = Number.isInteger(configuredImode) && configuredImode >= 1 && configuredImode <= 9
    ? configuredImode
    : 3;
  // APMonitor marks integer variables with the int_ prefix. IPOPT does not
  // enforce integrality, so select APOPT automatically when the model contains them.
  const hasIntegerVariables = /\bint_[A-Za-z0-9_]*\b/.test(document.getText());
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
      const range = document.getWordRangeAtPosition(position, /[A-Za-z_][A-Za-z0-9_]*/);
      if (!range) return undefined;
      const word = document.getText(range).toLowerCase();
      const info = HOVER_INFO[word];
      if (!info) return undefined;
      return new vscode.Hover(new vscode.MarkdownString(info), range);
    }
  }));

  context.subscriptions.push(vscode.commands.registerCommand("apmonitor.runModel", () => runCurrentModel(output)));
}

function deactivate() {}

module.exports = { activate, deactivate, validateText };
