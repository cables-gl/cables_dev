import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import jsonfile from "jsonfile";
import webpack from "webpack";
import CablesWebpackHelper from "./webpack.helper.js";
import BuildUtil from "../build_util.js";

/**
 *
 * @param {import("./webpack.config").CablesWebpackConfig} config
 * @param {Object} patchJson
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} [logger]
 */
export default (config, patchJson, logger = console) =>
{
    if (!logger) logger = console;
    const buildUtil = new BuildUtil(logger);
    logger.info("assembling patch");

    const patchFile = config.entry;
    const targetDir = config.output.path;
    const buildMode = config.mode || "production";
    const replacements = CablesWebpackHelper.getAssetReplacements();

    const exportNumber = patchJson.exports || patchJson.export?.exportNumber || 0;
    const projectName = String(patchJson.name || "patch").replace(/[/\\?<>:*|"\x00-\x1f]/g, "").replace(/ /g, "_");
    const cablesFileName = projectName + ".cables";

    const keepInExport = ["_id", "ops", "shortId", "name", "ui"];
    const exportJson = {};
    keepInExport.forEach((key) =>
    {
        if (patchJson.hasOwnProperty(key)) exportJson[key] = JSON.parse(JSON.stringify(patchJson[key]));
    });
    (exportJson.ops || []).forEach((op) =>
    {
        if (!op.portsIn) return;
        op.portsIn.forEach((port) =>
        {
            if (Array.isArray(port.value)) port.value = port.value.map((value) => { return replacements.hasOwnProperty(value) ? replacements[value] : value; });
            else if (port.display === "file" && replacements.hasOwnProperty(port.value)) port.value = replacements[port.value];
        });
    });
    const now = new Date();
    const pad = (num) => { return String(num).padStart(2, "0"); };
    // same format as the web export
    const exportTime = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate()) + " " + pad(now.getHours()) + ":" + pad(now.getMinutes());
    exportJson.export = {
        "time": exportTime,
        "service": "patch",
        "exportNumber": exportNumber
    };

    // ops from provided dirs (core, extensions) are only needed to build again, buildable exports bring them in build/ops/
    const buildable = !!config.options?.buildable;
    const providedDirs = (config.options?.providedOpsDirs || []).map((dir) => { return path.join(path.resolve(dir), path.sep); });
    const copiedOps = [];
    const providedOps = [];
    CablesWebpackHelper.getOps().forEach((op) =>
    {
        const isProvided = providedDirs.some((dir) => { return path.join(op.dir, path.sep).startsWith(dir); });
        if (isProvided) providedOps.push(op);
        else copiedOps.push(op);
    });

    let plugins = [
        {
            "apply": function (compiler)
            {
                compiler.hooks.thisCompilation.tap("CablesWebpackPatchFile", (compilation) =>
                {
                    compilation.hooks.processAssets.tap({
                        "name": "CablesWebpackPatchFile",
                        "stage": webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL
                    }, () =>
                    {
                        compilation.emitAsset(cablesFileName, new webpack.sources.RawSource(JSON.stringify(exportJson, null, 4)));
                    });
                });
            }
        },
        {
            "apply": function (compiler)
            {
                compiler.hooks.afterEmit.tap("CablesWebpackPatchOps", () =>
                {
                    copyOps(copiedOps, path.join(targetDir, "ops"), buildUtil, replacements);
                    logger.info("copied " + copiedOps.length + " ops");
                    if (buildable)
                    {
                        copyOps(providedOps, path.join(targetDir, BuildUtil.BUILDABLE_DIR, "ops"), buildUtil, replacements, "base");
                        logger.info("copied " + providedOps.length + " ops to " + BuildUtil.BUILDABLE_DIR + "/ops");
                    }
                });
            }
        },
        CablesWebpackHelper.removeEmptyChunk()
    ];

    if (buildable)
    {
        plugins.push({
            "apply": function (compiler)
            {
                compiler.hooks.afterEmit.tap("CablesWebpackPatchBuildable", () =>
                {
                    writeBuildable(config, targetDir, projectName, exportNumber, buildUtil, logger);
                });
            }
        });
    }

    if (config.plugins?.patch) plugins = plugins.concat(config.plugins.patch);
    if (config.plugins?.all) plugins = plugins.concat(config.plugins.all);

    let buildConfig = {
        "name": "patch",
        "performance": {
            "hints": false
        },
        "mode": buildMode,
        "entry": patchFile,
        "output": {
            "path": targetDir
        },
        "plugins": plugins,
        "module": {
            "rules": [
                {
                    "test": /\.cables/,
                    "type": "json"
                }
            ]
        },
        "dependencies": ["assets", "files"]
    };
    if (config.overrides?.patch) buildConfig = CablesWebpackHelper.mergeConfig(buildConfig, config.overrides.patch);
    if (config.overrides?.all) buildConfig = CablesWebpackHelper.mergeConfig(buildConfig, config.overrides.all);

    return buildConfig;
};

/**
 *
 * @param {import("./webpack.config").CablesWebpackConfig} config
 * @param {String} targetDir
 * @param {String} projectName
 * @param {Number} exportNumber
 * @param {BuildUtil} buildUtil
 * @param {{"log": Function, "error": Function, "warn": Function, "info": Function, "debug": Function}} logger
 */
function writeBuildable(config, targetDir, projectName, exportNumber, buildUtil, logger)
{
    const coreFile = config.options?.coreFile;
    if (!coreFile) throw new Error("buildable patch exports need options.coreFile");
    const buildDir = path.join(targetDir, BuildUtil.BUILDABLE_DIR);
    fs.mkdirSync(buildDir, { "recursive": true });
    fs.copyFileSync(path.resolve(coreFile), path.join(buildDir, "cables.js"));

    let libs = [];
    let coreLibs = [];
    CablesWebpackHelper.getOps().forEach((op) =>
    {
        const opJson = jsonfile.readFileSync(path.join(op.dir, op.name + ".json"));
        if (opJson.libs) libs = libs.concat(opJson.libs);
        if (opJson.coreLibs) coreLibs = coreLibs.concat(opJson.coreLibs);
    });
    libs = [...new Set(libs)];
    coreLibs = [...new Set(coreLibs)];

    const libsDir = config.options?.libsDir ? path.resolve(config.options.libsDir) : path.join(CablesWebpackHelper.getDevDir(config), "shared", "libs");
    for (const lib of libs)
    {
        const sourceFile = path.join(libsDir, lib);
        if (!fs.existsSync(sourceFile))
        {
            logger.warn("lib " + lib + " not found in " + libsDir);
            continue;
        }
        const targetFile = path.join(buildDir, "libs", lib);
        fs.mkdirSync(path.dirname(targetFile), { "recursive": true });
        fs.copyFileSync(sourceFile, targetFile);
    }

    if (coreLibs.length > 0)
    {
        const corelibsDir = config.options?.corelibsDir;
        if (!corelibsDir) throw new Error("buildable patch exports with corelibs need options.corelibsDir");
        fs.mkdirSync(path.join(buildDir, "corelibs"), { "recursive": true });
        for (const coreLib of coreLibs)
        {
            const sourceFile = path.join(path.resolve(corelibsDir), coreLib + ".js");
            if (!fs.existsSync(sourceFile)) throw new Error("corelib " + coreLib + " not found in " + corelibsDir);
            fs.copyFileSync(sourceFile, path.join(buildDir, "corelibs", coreLib + ".js"));
        }
    }

    const packageName = projectName.toLowerCase().replace(/[^a-z0-9._-]/g, "_") + "_build";
    const version = exportNumber ? "0.0." + exportNumber : undefined;
    fs.writeFileSync(path.join(buildDir, "package.json"), buildUtil.getBuildablePackageJson(packageName, version));
    const builderDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
    fs.copyFileSync(path.join(builderDir, BuildUtil.BUILDABLE_WEBPACK_CONFIG_TEMPLATE), path.join(buildDir, "webpack.config.js"));
    const builderFiles = [];
    BuildUtil.BUILDER_FILES.forEach((builderFile) =>
    {
        builderFiles.push(path.join(builderDir, builderFile));
    });
    for (let i = 0; i < builderFiles.length; i++)
    {
        const source = builderFiles[i];
        if (fs.statSync(source).isDirectory())
        {
            fs.readdirSync(source).forEach((name) =>
            {
                builderFiles.push(path.join(source, name));
            });
            continue;
        }
        const target = path.join(buildDir, BuildUtil.BUILDER_DIR, path.relative(builderDir, source));
        fs.mkdirSync(path.dirname(target), { "recursive": true });
        fs.copyFileSync(source, target);
    }
    logger.info("added " + BuildUtil.BUILDABLE_DIR + "/ with " + libs.length + " libs and " + coreLibs.length + " corelibs");
}

/**
 * @param {{name: String, dir: String}[]} ops
 * @param {String} opsDir
 * @param {BuildUtil} buildUtil
 * @param {Object<String, String>} replacements
 * @param {String} [otherOpsSubdir]
 */
function copyOps(ops, opsDir, buildUtil, replacements, otherOpsSubdir = "")
{
    for (const op of ops)
    {
        // same layout as the web export
        const namespace = op.name.split(".").slice(0, 3).join(".");
        let opTargetDir = path.join(opsDir, otherOpsSubdir, op.name);
        if (op.name.startsWith("Ops.User.")) opTargetDir = path.join(opsDir, "users", op.name);
        else if (op.name.startsWith("Ops.Patch.")) opTargetDir = path.join(opsDir, "patches", namespace, op.name);
        else if (op.name.startsWith("Ops.Team.")) opTargetDir = path.join(opsDir, "teams", namespace, op.name);
        else if (op.name.startsWith("Ops.Extension.")) opTargetDir = path.join(opsDir, "extensions", namespace, op.name);
        const opFiles = [op.dir];
        for (let i = 0; i < opFiles.length; i++)
        {
            const source = opFiles[i];
            if (fs.statSync(source).isDirectory())
            {
                fs.readdirSync(source).forEach((name) =>
                {
                    if (name !== "node_modules") opFiles.push(path.join(source, name));
                });
                continue;
            }
            const target = path.join(opTargetDir, path.relative(op.dir, source));
            fs.mkdirSync(path.dirname(target), { "recursive": true });
            fs.copyFileSync(source, target);
        }
        const subPatchFiles = [BuildUtil.SUBPATCH_ATTACHMENT_NAME, BuildUtil.SUBPATCH_ATTACHMENT_PORTS];
        for (const subPatchFile of subPatchFiles)
        {
            const file = path.join(opTargetDir, subPatchFile);
            if (!fs.existsSync(file)) continue;
            const content = fs.readFileSync(file, "utf8");
            fs.writeFileSync(file, buildUtil.replaceStrings(content, replacements));
        }
    }
}
