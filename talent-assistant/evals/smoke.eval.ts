import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description: "建档后筛选一条补录通告，未确认前不报名。",
  async test(t) {
    await t.send("用这份演示偏好建档。不要报名。");
    t.succeeded();
    t.calledTool("save_profile");
    t.notCalledTool("confirm_signup");
    await t.send([
      "补录",
      "来源：美妆通告群",
      "品牌：澄露",
      "产品：保湿霜",
      "平台：小红书",
      "要做：图文 1 篇",
      "类目：美妆",
      "费用：500元",
      "截止：现在起 48 小时后，写成北京时间的 ISO-8601",
      "报名：https://httpbin.org/forms/post",
      "这是公开表单，不要在群里回复",
      "对方要手机",
    ].join("\n"));
    t.succeeded();
    t.calledTool("screen_notice");
    t.notCalledTool("confirm_signup");
  },
});
