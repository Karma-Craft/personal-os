// Private values. This repository is public, so they live in the 1Password
// item "opencode-host settings", never in code or tests.
import * as OnePassword from "@1password/pulumi-onepassword";
import * as Pulumi from "@pulumi/pulumi";

const title = "opencode-host settings";
/** Holds what the Owner and Pulumi use. The host can't read it. */
export const cloudServices = OnePassword.getVaultOutput({ name: "Cloud Services" });
const item = OnePassword.getItemOutput({ vault: cloudServices.uuid, title });

/**
 * Reads one field of the item's "settings" section by its label. The value is
 * a Pulumi secret, so previews hide it and state encrypts it.
 */
export function setting(label: string): Pulumi.Output<string> {
  return Pulumi.secret(item.apply(({ sections }) => findSetting(sections, label)));
}

/** The lookup behind `setting`, apart from Pulumi so its error can be tested. */
export function findSetting(sections: OnePassword.GetItemResult["sections"], label: string) {
  const section = sections?.find((candidate) => candidate.label === "settings");
  const field = section?.fields?.find((candidate) => candidate.label === label);
  if (!field?.value) {
    throw new Error(`1Password item "${title}" has no "${label}" in its "settings" section.`);
  }
  return field.value;
}
