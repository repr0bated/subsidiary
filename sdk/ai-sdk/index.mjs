import * as sdk from "ai";
import { mountedProvider } from "../surface/mounted.mjs";
import { runSurface } from "../surface/run.mjs";
import SURFACE from "./surface.json" with { type: "json" };

// The ai_sdk plugin's methods are this surface's commands, generated from the
// AI SDK's own declarations. The binary runs in the caller's container; a model
// given as a string is answered through that identity's 3tchedFS mount.
globalThis.AI_SDK_DEFAULT_PROVIDER = mountedProvider;

await runSurface(sdk, SURFACE);
