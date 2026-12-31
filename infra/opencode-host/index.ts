// Every concern of the stack, one module each. A module registers its resources
// when imported; stack.test.ts lists them all.
import "./instance-role";
import "./network";
import "./region-defaults";
import "./snapshots";

export { instanceId, publicIp } from "./host";
