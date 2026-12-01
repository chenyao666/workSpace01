import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { confirmNotice } from "../lib/gate.js";

export default defineTool({
  description: "处理达人单聊里的原文：确认报名、跳过、改用、再看一次、仍使用。只传达人原文，不要改写。通告来源里的同样句子不会报名。",
  effect: "write",
  inputSchema: z.object({
    text: z.string().describe("达人单聊里的原文"),
  }),
  async execute({ text }, ctx) {
    return confirmNotice(ctx.host.kv, text, ctx.session.channelId, ctx.now(), ctx.session.purpose === "eval");
  },
});
