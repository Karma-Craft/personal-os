// One module per concern. Each registers its resources when imported, and its
// `<concern>.expected.ts` lists them and any outputs it adds here.
import "./region-defaults";
import "./snapshots";

export { instanceId, publicIp } from "./host";
