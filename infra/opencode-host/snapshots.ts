// Daily snapshots of the host, kept for 7 days by Data Lifecycle Manager (DLM).
import * as AWS from "@pulumi/aws";
import * as Pulumi from "@pulumi/pulumi";

/** An instance with this tag gets daily snapshots of all its disks. */
export const snapshotTag = { DailySnapshots: "opencode-host" };

const accountId = AWS.getCallerIdentityOutput().accountId;
const region = AWS.getRegionOutput().region;

const role = new AWS.iam.Role("opencode-host-snapshots", {
  assumeRolePolicy: Pulumi.jsonStringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "dlm.amazonaws.com" },
        Action: "sts:AssumeRole",
        Condition: {
          StringEquals: { "aws:SourceAccount": accountId },
          ArnLike: {
            "aws:SourceArn": Pulumi.interpolate`arn:aws:dlm:${region}:${accountId}:policy/*`,
          },
        },
      },
    ],
  }),
});

// The part of AWS's documented DLM policy that daily snapshots use. It leaves
// out sharing and copying, because snapshots hold the host's secrets.
const rolePolicy = new AWS.iam.RolePolicy("opencode-host-snapshots", {
  role: role.id,
  policy: JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "ManageSnapshots",
        Effect: "Allow",
        Action: [
          "ec2:CreateSnapshot",
          "ec2:CreateSnapshots",
          "ec2:DeleteSnapshot",
          "ec2:DescribeInstances",
          "ec2:DescribeSnapshots",
          "ec2:DescribeVolumes",
        ],
        Resource: "*",
      },
      {
        Sid: "TagSnapshots",
        Effect: "Allow",
        Action: "ec2:CreateTags",
        Resource: "arn:aws:ec2:*::snapshot/*",
      },
    ],
  }),
});

// Targets the instance, not its volume, so a disk replaced during a restore
// stays covered.
new AWS.dlm.LifecyclePolicy(
  "opencode-host",
  {
    description: "Daily snapshots of the remote host",
    executionRoleArn: role.arn,
    state: "ENABLED",
    policyDetails: {
      resourceTypes: ["INSTANCE"],
      targetTags: snapshotTag,
      schedules: [
        {
          name: "Daily snapshots kept 7 days",
          createRule: { interval: 24, intervalUnit: "HOURS", times: "08:00" },
          retainRule: { interval: 7, intervalUnit: "DAYS" },
          // The README finds the host's snapshots by this tag.
          tagsToAdd: { Name: "opencode-host" },
        },
      ],
    },
  },
  { dependsOn: [rolePolicy] },
);
