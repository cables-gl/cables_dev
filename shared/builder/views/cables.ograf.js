const PATCH_ID = "__CABLES_PATCH_ID__";
const PATCH_JS = "__CABLES_PATCH_JS__";
const ASSET_PATH = "__CABLES_ASSET_PATH__";
// op dependencies that are not bundled into patch.js, loaded before it
const LIBRARIES = "__CABLES_LIBRARIES__";

// the OGraf op in the patch (Ops.Team.OGraf.OGraf) implements the actions in op.ograf
class CablesGraphic extends HTMLElement
{
    #patch = null;
    #op = null;
    #canvas = null;
    #baseUrl = new URL(".", import.meta.url).href;

    async load(params)
    {
        this.#canvas = document.createElement("canvas");
        this.#canvas.style.width = "100%";
        this.#canvas.style.height = "100%";
        this.appendChild(this.#canvas);

        if (!window.CABLES || !window.CABLES.exportedPatches || !window.CABLES.exportedPatches[PATCH_ID])
        {
            await this.#loadLibraries();
            await this.#loadScript(PATCH_JS);
        }

        await new Promise((resolve) =>
        {
            this.#patch = new CABLES.Patch({
                "patch": CABLES.exportedPatches[PATCH_ID],
                "prefixAssetPath": this.#baseUrl,
                "assetPath": ASSET_PATH,
                "glCanvas": this.#canvas,
                "glCanvasResizeToWindow": false,
                // "doRequestAnimation": !params || params.renderType !== "non-realtime",
                "canvas": { "alpha": true, "premultipliedAlpha": false, "preserveDrawingBuffer": true },
                "onError": (...args) => { console.error(...args); },
                "onFinishedLoading": () => { resolve(); }
            });
            this.#patch.pause();
        });
        this.#op = this.#patch.ops.find((op) => { return op.ograf; }) || null;
        return this.#call("load", params);
    }

    async dispose()
    {
        if (this.#patch) this.#patch.dispose();
        if (this.#canvas) this.#canvas.remove();
        this.#patch = null;
        this.#op = null;
        this.#canvas = null;
        return { "statusCode": 200 };
    }

    async updateAction(params) { return this.#call("updateAction", params); }

    async playAction(params) { return this.#call("playAction", params); }

    async stopAction(params) { return this.#call("stopAction", params); }

    async customAction(params) { return this.#call("customAction", params); }

    async goToTime(params) { return this.#call("goToTime", params); }

    async setActionsSchedule(params) { return this.#call("setActionsSchedule", params); }

    #call(name, params)
    {
        const handler = this.#op && this.#op.ograf;
        if (!handler || !handler[name]) return { "statusCode": 501, "statusMessage": "patch has no OGraf op" };
        return handler[name](params || {});
    }

    async #loadLibraries()
    {
        for (let i = 0; i < LIBRARIES.length; i++)
        {
            const library = LIBRARIES[i];
            if (library.type === "module")
            {
                const libraryModule = await import(new URL(library.src, this.#baseUrl).href);
                if (library.export) window[library.export] = libraryModule;
            }
            else
            {
                await this.#loadScript(library.src);
            }
        }
    }

    #loadScript(src)
    {
        return new Promise((resolve, reject) =>
        {
            const script = document.createElement("script");
            script.src = new URL(src, this.#baseUrl).href;
            script.onload = resolve;
            script.onerror = reject;
            document.head.appendChild(script);
        });
    }
}

export default CablesGraphic;
