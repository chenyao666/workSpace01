import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { loadState, profileGaps, saveState, type ContactKind, type Profile } from "../lib/gate.js";

const contact = z.enum(["email", "phone", "wechat", "recipient", "address"]);

const account = z.object({
  name: z.string(),
  platform: z.string(),
  homepage: z.string(),
  category: z.string(),
  followers: z.number().int().nonnegative(),
  formats: z.array(z.string()),
  weeklyCap: z.number().int().positive(),
  feeFloor: z.number().int().nonnegative(),
  acceptCategories: z.array(z.string()),
  rejectCategories: z.array(z.string()),
  sampleOnly: z.boolean(),
  template: z.string(),
  contacts: z.object({
    email: z.string().optional(),
    phone: z.string().optional(),
    wechat: z.string().optional(),
    recipient: z.string().optional(),
    address: z.string().optional(),
  }),
  authorizedContacts: z.array(contact),
});

export default defineTool({
  description: "保存达人偏好、账号卡和盯守卡。没填完也可以保存，但不会因此发出确认卡。",
  effect: "idempotent",
  inputSchema: z.object({
    talentWechat: z.string(),
    timezone: z.string().default("Asia/Shanghai"),
    blockedBrands: z.array(z.string()).default([]),
    blockedWords: z.array(z.string()).default([]),
    brandCooldownDays: z.number().int().positive().default(30),
    accounts: z.array(account),
    watches: z.array(z.object({
      assistantWechat: z.string(),
      accountNames: z.array(z.string()),
      conversations: z.array(z.object({
        name: z.string(),
        kind: z.enum(["group", "forward"]),
        authorizedAt: z.string(),
      })),
    })),
  }),
  async execute(input, ctx) {
    const profile: Profile = {
      talentWechat: input.talentWechat.trim(),
      timezone: input.timezone.trim() || "Asia/Shanghai",
      blockedBrands: input.blockedBrands,
      blockedWords: input.blockedWords,
      brandCooldownDays: input.brandCooldownDays,
      accounts: input.accounts.map((item) => {
        const allowed = new Set<ContactKind>(item.authorizedContacts);
        const contacts: Profile["accounts"][number]["contacts"] = {};
        for (const kind of allowed) {
          const value = item.contacts[kind]?.trim();
          if (value) contacts[kind] = value;
        }
        return { ...item, name: item.name.trim(), contacts };
      }),
      watches: input.watches,
    };
    const state = await loadState(ctx.host.kv);
    state.profile = profile;
    await saveState(ctx.host.kv, state);
    const missing = profileGaps(profile);
    return {
      ok: missing.length === 0,
      missing,
      reply: missing.length === 0
        ? "偏好已齐。之后只处理已授权对话里的新消息，或你以「补录」发来的通告。"
        : `已记下，但还缺：${missing.join("、")}。缺这些之前不发确认卡，也不报名。`,
    };
  },
});
