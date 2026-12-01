import { defineAgent } from "@grok/agent-sdk";

export default defineAgent({
  name: "达人报名助理",
  description: "听已授权来源里的推广，硬条件全过才请达人确认，确认后才报名。",
  model: {
    id: "grok-4.7",
    params: [
      { id: "reasoning_effort", value: "high" },
      { id: "fast", value: "true" },
    ],
  },
  // Notices are untrusted. Keep shell and file tools off. Server tools stay available.
  tools: [],
  hosting: {
    egressDomains: ["httpbin.org"],
  },
});
