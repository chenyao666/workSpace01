import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { screenNotice } from "../lib/gate.js";

const contact = z.enum(["email", "phone", "wechat", "recipient", "address"]);

export default defineTool({
  description: "把已抽取的推广交给硬条件筛选。不要自己决定过不过关。reply 非空且 silent 为 false 时，原样发给达人。",
  effect: "write",
  inputSchema: z.object({
    brand: z.string().default(""),
    product: z.string().default(""),
    platform: z.string().default(""),
    format: z.string().default(""),
    quantity: z.string().default(""),
    feeAmount: z.number().int().nullable().default(null),
    feeText: z.string().default(""),
    commissionOnly: z.boolean().default(false),
    sampleOnly: z.boolean().default(false),
    followerMin: z.number().int().nullable().default(null),
    category: z.string().default(""),
    deadline: z.string().default(""),
    restrictions: z.string().default(""),
    applyUrl: z.string().default(""),
    replyMode: z.enum(["form", "group", "dm_brand", "unknown"]).default("unknown"),
    requiredContacts: z.array(contact).default([]),
    sourceConversation: z.string(),
    assistantWechat: z.string().default(""),
    sourceText: z.string(),
    messageAt: z.string().default(""),
  }),
  async execute(input, ctx) {
    return screenNotice(ctx.host.kv, input, ctx.now());
  },
});
