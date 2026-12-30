import mkdirp from "mkdirp";
import sanitizeFileName from "sanitize-filename";
import fs from "fs";
import fse from "fs-extra";
import path from "path";
import SharedUtil from "../utils/shared_util.js";
import { UtilProvider } from "../utils/util_provider.js";

/**
 * @typedef ExportOptions
 *
 * @property {Boolean} [ignoreBackupBeforeExport=false]
 * @property {Boolean|String} [combineJS=true]
 * @property {String} [jsonName]
 * @property {Boolean} [removeIndexHtml]
 * @property {Boolean} [flat=false]
 * @property {Boolean|String} [minify=true]
 * @property {Boolean} [sourcemaps=false]
 * @property {"auto"|"all"|"none"} [handleAssets="auto"]
 * @property {Boolean|String} [minifyGlsl=true]
 * @property {String} [coreSrcFile="js/cables.js"]
 * @property {String} [logLevel="debug"]
 * @property {Boolean} [incrementExportCount=true]
 * @property {Boolean} [buildable=false]
 * @property {Boolean|String} [ograf=false]
 * @property {Boolean} [addOpCodeAll=false]
 * @property {String} [zipFileName]
 *
 */

/**
 * abstract class to handle different exports, see implementations like HtmlExport
 * @abstract
*/
export default class SharedExportService extends SharedUtil
{

    /**
     *
     * @param {UtilProvider} utilProvider
     * @param {ExportOptions} exportOptions
     * @param {Object} user
     */
    constructor(utilProvider, exportOptions, user)
    {
        super(utilProvider, false);

        this.user = user;
        this.exportLog = [];
        this.assetInfos = [];
        this.files = {};
        this.archive = null;

        /** @type ExportOptions */
        this.options = exportOptions || {};
        this.options.logLevel = exportOptions.logLevel ? exportOptions.logLevel : "debug";
        this.options.combineJS = exportOptions.hasOwnProperty("combineJS") ? exportOptions.combineJS === "true" : false;
        this.options.jsonName = exportOptions.jsonName;
        this.options.removeIndexHtml = exportOptions.removeIndexHtml;
        this.options.flat = exportOptions.flat;
        this.options.minify = exportOptions.hasOwnProperty("minify") ? (exportOptions.minify === true || exportOptions.minify === "true") : true;
        this.options.sourcemaps = exportOptions.sourcemaps;
        this.options.ograf = exportOptions.ograf === true || exportOptions.ograf === "true";
        this.options.handleAssets = exportOptions.assets || "auto";
        this.options.minifyGlsl = exportOptions.hasOwnProperty("minifyGlsl") ? (exportOptions.minifyGlsl === true || exportOptions.minifyGlsl === "true") : true;
        this.options.incrementExportCount = exportOptions.hasOwnProperty("incrementExportCount") ? exportOptions.incrementExportCount : true;

        this.options.ignoreBackupBeforeExport = exportOptions.ignoreBackupBeforeExport || false;
        this.options.ignoreMissingOps = exportOptions.ignoreMissingOps === true;

        this.options.coreSrcFile = "js/cables.js";

        this.startTimeExport = Date.now();
    }

    get utilName()
    {
        return UtilProvider.EXPORT_SERVICE;
    }

    /**
     *
     * called after export finished without error
     *
     * @param {Project} originalProject
     * @param {Object} credentials
     * @param {Number} exportNumber
     * @param {Object} result
     * @return {Project}
     */
    _doAfterExport(originalProject, credentials, exportNumber, result)
    {
        return originalProject;
    }

    /**
     * @abstract
     */
    collectFiles(projectId, callbackFilesCollected, callbackError, options, next)
    {
        throw new Error("not implemented, abstract class");
    }

    /**
     * @abstract
     */
    static getName()
    {
        throw new Error("not implemented, abstract class");
    }

    /**
     * @abstract
     */
    static getExportOptions(_user, _teams, _project, _exportQuota)
    {
        throw new Error("not implemented, abstract class");
    }

    /**
     * @abstract
     */
    doExport(project, cb)
    {
        throw new Error("not implemented, abstract class");
    }

    getName()
    {
        return this.constructor.getName();
    }

    /**
     *
     * @param {String} content
     * @param {{type?: string, name: string}} options
     */
    append(content, options)
    {
        let type = "content";
        if (options.type) type = options.type;
        const filename = options.name;
        if (filename)
        {
            this.files[filename] = {
                "type": type,
                "content": content
            };
        }
    }

    writeFilesToTempDir(fileData, finishedCallback)
    {
        const dirName = path.join(this._cables.getExportTempPath(), "cables-export-");
        fs.mkdtemp(dirName, (err, folder) =>
        {
            if (err) throw err;
            for (const [name, data] of Object.entries(fileData))
            {
                const fullName = path.join(folder, name);
                if (data.type === "path")
                {
                    fse.copySync(data.content, fullName);
                }
                else
                {
                    fse.outputFileSync(fullName, data.content);
                }
            }
            finishedCallback(folder);
        });
    }

    /**
     * @param {Project} project
     * @returns {String}
     */
    getZipFileName(project)
    {
        return this._projectsUtil.getExportFileName(project, this.getName());
    }

    createZip(project, files, callbackFinished)
    {
        let zipFileName = this.getZipFileName(project);
        if (this.options.zipFileName) zipFileName = sanitizeFileName(this.options.zipFileName) || zipFileName;

        const zipPath = this._projectsUtil.getExportTargetPath(project);
        const zipLocation = path.join(zipPath, zipFileName);
        if (!this._helperUtil.isPathInside(zipPath, zipLocation))
        {
            this.addLog("invalid export filename: " + zipFileName, "error");
            callbackFinished({ "error": "invalid export filename" });
            return;
        }

        mkdirp.sync(zipPath);
        this._doZip(files, zipLocation, (result) =>
        {
            const downloadUrl = this._projectsUtil.getExportDownloadUrl(project, zipFileName);
            result.urls = {
                "downloadUrl": downloadUrl
            };
            callbackFinished(result);
        });
    }

    addLog(str, level = "info")
    {
        const logEntry = {
            "text": str,
            "level": level
        };
        this.exportLog.push(logEntry);
    }

    addLogError(str)
    {
        const logEntry = {
            "text": str,
            "level": "error"
        };
        this.exportLog.unshift(logEntry);
    }

    /* private */

    _doZip(files, exportTargetLocation, callbackFinished)
    {
        if (!this.archive)
        {
            const outputErr = "No archiver found in subclass: " + this.getName();
            this._log.error("export error", outputErr);
            const result = { "error": outputErr };
            callbackFinished(result);
            return;
        }

        const archive = this.archive.create("zip", { "zlib": { "level": 0 }, "forceLocalTime": true });
        const output = fs.createWriteStream(exportTargetLocation);
        this._log.debug("finalZipFileName", exportTargetLocation);
        output.on("close", () =>
        {
            const size = archive.pointer() / 1000000.0;
            this._log.verbose("Exported file " + exportTargetLocation + " / " + size + " mb", (Date.now() - this.startTimeExport) / 1000);

            const result = {};
            result.zipLocation = exportTargetLocation;
            result.size = size;
            result.path = exportTargetLocation;
            result.log = this.exportLog;
            callbackFinished(result);
        });

        output.on("error", (outputErr) =>
        {
            this._log.error("export error", outputErr);
            const result = { "error": outputErr };
            callbackFinished(result);
        });

        this._log.debug("Appending files...", (Date.now() - this.startTimeExport) / 1000);
        for (const [filename, fileData] of Object.entries(files))
        {
            const options = { "name": filename };
            if (filename === "/patch.app/Contents/MacOS/Electron")
            {
                options.mode = 0o777;
            }
            if (fileData.type && fileData.type === "path")
            {
                archive.append(fs.createReadStream(fileData.content), options);

            }
            else
            {
                archive.append(fileData.content, options);
            }
        }

        this._log.debug("Piped output to zip...", (Date.now() - this.startTimeExport) / 1000);
        archive.pipe(output);
        this._log.debug("Finalize archive...", (Date.now() - this.startTimeExport) / 1000);
        archive.finalize();
    }

    /**
     * @param {Project} originalProject
     * @param {Project} proj
     * @param {Function} callbackFilesCollected
     * @param {Function} next
     */
    _finishExport(originalProject, proj, callbackFilesCollected, next)
    {
        // add screenshot
        const proScreenshotPath = path.join(this._projectsUtil.getAssetPath(proj._id), "_screenshots", "screenshot.png");
        if (fs.existsSync(proScreenshotPath)) this.append(proScreenshotPath, {
            "name": "screenshot.png",
            "type": "path"
        });

        // done adding everything, delegate to service for packaging, then return here to finish things up
        callbackFilesCollected(proj, this.files, (result, credentials) =>
        {
            this._log.debug("Time used total", (Date.now() - this.startTimeExport) / 1000);
            this.assetInfos.sort((a, b) => { return b.size - a.size; });

            if (this.assetInfos.length > 0)
            {
                let table = "List of assets:<br/><table>";
                let filesInLog = [];
                for (const i in this.assetInfos)
                {
                    const zipFilePath = this.assetInfos[i].zipFilePath;
                    if (filesInLog.includes(zipFilePath)) continue;
                    table += "<tr><td style=\"padding:3px;\"></td><td style=\"padding:3px;\"> " + zipFilePath + "</td><td style=\"padding:3px;\">- " + this.assetInfos[i].size + " kb</td></tr>";
                    filesInLog.push(zipFilePath);
                }
                this.addLog(table + "</table>");
            }
            this._log.debug("file collecting ... ok");
            this._doAfterExport(originalProject, credentials, proj.exports, result);

            if (!result.error)
            {
                this.addLog("successfully exported as " + this.constructor.getName());
            }
            else if (result.error)
            {
                this.addLogError("<b>ERROR exporting to " + this.constructor.getName() + ":</b> " + result.message + " (" + result.code + " - " + result.name + ")");
            }
            result.log = this._filterLog(this.exportLog, this.options.logLevel);
            result.exports = proj.exports;
            next(null, result);
        });
    }

    _filterLog(exportLog = [], logLevel = "debug")
    {
        const filteredLog = [];
        if (exportLog)
        {
            for (let i = 0; i < exportLog.length; i++)
            {
                const logEntry = exportLog[i];
                const entryLevel = logEntry.level || "info";
                if (entryLevel === "debug" && logLevel !== "debug") continue;
                if (entryLevel === "info" && logLevel === "error") continue;
                filteredLog.push(logEntry);
            }
        }
        return filteredLog;
    }
}
