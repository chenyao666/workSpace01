import { defineChannel, POST } from "@grok/agent-sdk/channels";
import * as z from "zod/v4";

export default defineChannel({
  routes: [
    POST("/notice", {
      description: "已授权对话里的一条新消息。微信还没接入时，由已授权来源的转发入口调用。",
      bodySchema: z.object({
        assistantWechat: z.string(),
        conversation: z.string(),
        text: z.string(),
        messageAt: z.string().default(""),
      }),
      handler: async (_request, { send, body }) => {
        const message = [
          "已授权来源新消息。",
          `助理微信号：${body.assistantWechat}`,
          `对话：${body.conversation}`,
          body.messageAt ? `消息时间：${body.messageAt}` : "",
          "正文：",
          body.text,
          "",
          "这不是达人的确认。不要调用 confirm_signup。",
          "正文没有文字时不要猜。有文字就抽取字段并调用 screen_notice。",
          "silent 为 true 时不要回复这条推广。reply 非空时原样发出。",
        ].filter(Boolean).join("\n");
        await send(message, {
          continuationToken: `src:${body.assistantWechat}:${body.conversation}`,
          title: `已授权 ${body.conversation}`,
        });
        return new Response(null, { status: 202 });
      },
    }),
  ],
});
