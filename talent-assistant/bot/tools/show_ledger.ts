import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { readLedger } from "../lib/gate.js";

export default defineTool({
  description: "查看这份达人的偏好是否齐、今天发出的确认卡数量，以及台账每一行的状态。",
  effect: "read",
  inputSchema: z.object({}),
  async execute(_input, ctx) {
    return readLedger(ctx.host.kv, ctx.now());
  },
});
