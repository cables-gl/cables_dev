import writeFileAtomic from "write-file-atomic";
import mkdirp from "mkdirp";
import path from "path";
import SharedUtil from "./shared_util.js";
import { UtilProvider } from "./util_provider.js";

/**
 * @abstract
 */
export default class SharedStorageUtil extends SharedUtil
{

    get utilName()
    {
        return UtilProvider.STORAGE_UTIL;
    }

    /**
     *
     * @param {String} filename
     * @param {any} data
     */
    writeFileSync(filename, data)
    {
        mkdirp.sync(path.dirname(filename));
        writeFileAtomic.sync(filename, data);
    }

    /**
     *
     * @param {String} filename
     * @param {any} data
     * @param {Number} [spaces=4]
     * @param {(this: any, key: string, value: any) => any} [replacer]
     * @returns
     */
    writeJsonFileSync(filename, data, spaces = 4, replacer = null)
    {
        mkdirp.sync(path.dirname(filename));
        const json = JSON.stringify(data, replacer, spaces) + "\n";
        return writeFileAtomic.sync(filename, json);
    }

    /**
     *
     * @param {String} filename
     * @param {Object} data
     * @returns
     */
    writeOpJsonFileSync(filename, data)
    {
        mkdirp.sync(path.dirname(filename));
        data = this._sortKeys(data);
        const json = JSON.stringify(data, null, 4) + "\n";
        return writeFileAtomic.sync(filename, json);
    }

    /**
     * @param {any} v
     * @returns {any}
     */
    _sortKeys(v)
    {
        if (Array.isArray(v)) return v.map((e) => { return this._sortKeys(e); });
        if (v && typeof v === "object" && v.constructor === Object)
        {
            const o = {};
            for (const k of Object.keys(v).sort()) o[k] = this._sortKeys(v[k]);
            return o;
        }
        return v;
    }

}
