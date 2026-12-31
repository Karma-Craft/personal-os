// Settings for the whole account in this Region, not only the host: snapshots
// hold the host's secrets, so none may be unencrypted or public.
import * as AWS from "@pulumi/aws";

new AWS.ebs.EncryptionByDefault("opencode-host", { enabled: true });

new AWS.ebs.SnapshotBlockPublicAccess("opencode-host", { state: "block-all-sharing" });

// AWS has no stricter state for AMIs: one already public would stay public.
new AWS.ec2.ImageBlockPublicAccess("opencode-host", { state: "block-new-sharing" });
