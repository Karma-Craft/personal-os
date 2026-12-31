// Every concern of the stack, one module each. A module registers its resources
// when imported; stack.test.ts lists them all.
import "./alert-test";
import { createAlertTopicPolicy } from "./alerts";
import "./dns-firewall";
import "./host-alarms";
import "./instance-role";
import "./network";
import "./region-defaults";
import "./snapshots";

export { instanceId, publicIp } from "./host";

// The imports above run first, so every alert publisher is in by now.
createAlertTopicPolicy();
