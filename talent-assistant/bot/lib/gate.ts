export type ContactKind = "email" | "phone" | "wechat" | "recipient" | "address";

export type Account = {
  name: string;
  platform: string;
  homepage: string;
  category: string;
  followers: number;
  formats: string[];
  weeklyCap: number;
  feeFloor: number;
  acceptCategories: string[];
  rejectCategories: string[];
  sampleOnly: boolean;
  template: string;
  contacts: Partial<Record<ContactKind, string>>;
  authorizedContacts: ContactKind[];
};

export type Conversation = {
  name: string;
  kind: "group" | "forward";
  authorizedAt: string;
};

export type Watch = {
  assistantWechat: string;
  accountNames: string[];
  conversations: Conversation[];
};

export type Profile = {
  talentWechat: string;
  timezone: string;
  blockedBrands: string[];
  blockedWords: string[];
  brandCooldownDays: number;
  accounts: Account[];
  watches: Watch[];
};

export type ReplyMode = "form" | "group" | "dm_brand" | "unknown";

export type NoticeInput = {
  brand: string;
  product: string;
  platform: string;
  format: string;
  quantity: string;
  feeAmount: number | null;
  feeText: string;
  commissionOnly: boolean;
  sampleOnly: boolean;
  followerMin: number | null;
  category: string;
  deadline: string;
  restrictions: string;
  applyUrl: string;
  replyMode: ReplyMode;
  requiredContacts: ContactKind[];
  sourceConversation: string;
  assistantWechat: string;
  sourceText: string;
  messageAt: string;
};

export type Row = {
  fingerprint: string;
  linkKey: string;
  tupleKey: string;
  heardAt: string;
  assistantWechat: string;
  sourceConversation: string;
  sourceText: string;
  extracted: NoticeInput;
  status: string;
  reason: string;
  recommendedAccount: string;
  alternateAccounts: string[];
  cardId: string;
  cardSentAt: string;
  confirmExpiresAt: string;
  confirmedAt: string;
  submittedAt: string;
  receipt: string;
  packet: string;
  route: "" | "form" | "human";
  why: string;
  needsReuseConfirm: boolean;
  reuseConfirmed: boolean;
  hintSent: boolean;
  noResubmit: boolean;
  holdDate: string;
  usedPhone: string;
  usedAddress: string;
};

export type State = {
  profile: Profile | null;
  cardSeq: number;
  rows: Row[];
  imageless: Record<string, number>;
  cardsSent: Record<string, number>;
};

export type GateReply = {
  status: string;
  silent: boolean;
  reply: string;
  cardId: string;
  stored: boolean;
};

type Kv = {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
};

const STATE_KEY = "talent-state";
const VETO = /排他|唯一合作|排竞|保量|垫付|押金|赔偿|违约金/;
const CONTACT_LABEL: Record<ContactKind, string> = {
  email: "邮箱",
  phone: "手机",
  wechat: "微信号",
  recipient: "收货人",
  address: "收货地址",
};

export function emptyState(): State {
  return { profile: null, cardSeq: 1000, rows: [], imageless: {}, cardsSent: {} };
}

export async function loadState(kv: Kv): Promise<State> {
  const raw = await kv.get(STATE_KEY);
  if (!raw || typeof raw !== "object") return emptyState();
  const value = raw as Partial<State>;
  return {
    profile: value.profile ?? null,
    cardSeq: typeof value.cardSeq === "number" ? value.cardSeq : 1000,
    rows: Array.isArray(value.rows) ? value.rows : [],
    imageless: value.imageless ?? {},
    cardsSent: value.cardsSent ?? {},
  };
}

export async function saveState(kv: Kv, state: State): Promise<void> {
  await kv.put(STATE_KEY, state);
}

export function profileGaps(profile: Profile | null): string[] {
  if (!profile) return ["整份偏好"];
  const gaps: string[] = [];
  if (!profile.talentWechat.trim()) gaps.push("达人本人的微信号");
  if (profile.accounts.length === 0) gaps.push("至少一张账号卡");
  if (profile.watches.length === 0) gaps.push("至少一张盯守卡");
  for (const account of profile.accounts) {
    const name = account.name || "未命名号";
    if (!account.platform.trim()) gaps.push(`${name}的平台`);
    if (!account.name.trim()) gaps.push("账号名");
    if (!account.homepage.trim()) gaps.push(`${name}的主页链接`);
    if (!account.category.trim()) gaps.push(`${name}的主要类目`);
    if (!Number.isInteger(account.followers) || account.followers < 0) gaps.push(`${name}的粉丝量级`);
    if (account.formats.length === 0) gaps.push(`${name}能做的形式`);
    if (!Number.isInteger(account.weeklyCap) || account.weeklyCap < 1) gaps.push(`${name}的每周接单上限`);
    if (!Number.isInteger(account.feeFloor) || account.feeFloor < 0) gaps.push(`${name}的费用底线`);
    if (!templateOk(account.template)) gaps.push(`${name}的报名模板`);
    for (const kind of account.authorizedContacts) {
      if (!account.contacts[kind]?.trim()) gaps.push(`${name}已授权的${CONTACT_LABEL[kind]}`);
    }
  }
  for (const watch of profile.watches) {
    if (!watch.assistantWechat.trim()) gaps.push("助理微信号");
    if (watch.accountNames.length === 0) gaps.push(`${watch.assistantWechat || "助理"}负责的号`);
    if (watch.conversations.length === 0) gaps.push(`${watch.assistantWechat || "助理"}的已授权对话`);
  }
  const usable = profile.accounts.some((account) => account.acceptCategories.length > 0);
  if (profile.accounts.length > 0 && !usable) gaps.push("至少一个号的愿意接类目");
  return gaps;
}

export async function screenNotice(
  kv: Kv,
  input: NoticeInput,
  now: Date,
): Promise<GateReply> {
  const state = await loadState(kv);
  expireCards(state, now);
  const reply = screenInto(state, input, now);
  await saveState(kv, state);
  return reply;
}

export async function confirmNotice(
  kv: Kv,
  text: string,
  channelId: string,
  now: Date,
  skipNetwork: boolean,
): Promise<GateReply> {
  const state = await loadState(kv);
  expireCards(state, now);
  if (channelId === "inbox") {
    return {
      status: "未确认",
      silent: false,
      reply: "这句话出现在通告来源里，不算确认。请在和助理的单聊里回复「确认报名」加卡号。",
      cardId: "",
      stored: false,
    };
  }
  const reply = await confirmInto(state, text.trim(), now, skipNetwork, async () => {
    await saveState(kv, state);
  });
  await saveState(kv, state);
  return reply;
}

export async function readLedger(kv: Kv, now: Date): Promise<{
  ready: boolean;
  missing: string[];
  cardsSentToday: number;
  imagelessToday: number;
  rows: Array<{ cardId: string; status: string; brand: string; product: string; account: string; reason: string }>;
}> {
  const state = await loadState(kv);
  const tz = state.profile?.timezone || "Asia/Shanghai";
  const day = dayKey(now, tz);
  return {
    ready: profileGaps(state.profile).length === 0,
    missing: profileGaps(state.profile),
    cardsSentToday: state.cardsSent[day] ?? 0,
    imagelessToday: state.imageless[day] ?? 0,
    rows: state.rows.map((row) => ({
      cardId: row.cardId,
      status: row.status,
      brand: row.extracted.brand,
      product: row.extracted.product,
      account: row.recommendedAccount,
      reason: row.reason,
    })),
  };
}

function screenInto(state: State, input: NoticeInput, now: Date): GateReply {
  const gaps = profileGaps(state.profile);
  if (gaps.length > 0 || !state.profile) {
    return {
      status: "偏好未完成",
      silent: false,
      reply: `偏好还没填完，先不推、不报。缺：${gaps.join("、")}`,
      cardId: "",
      stored: false,
    };
  }
  const profile = state.profile;
  const tz = profile.timezone || "Asia/Shanghai";
  if (!input.sourceText.trim()) {
    const day = dayKey(now, tz);
    state.imageless[day] = (state.imageless[day] ?? 0) + 1;
    return {
      status: "纯图片",
      silent: true,
      reply: "",
      cardId: "",
      stored: false,
    };
  }
  if (isCommand(input.sourceText)) {
    return {
      status: "不是通告",
      silent: true,
      reply: "",
      cardId: "",
      stored: false,
    };
  }
  const hasSubject = input.brand.trim() !== "" || input.product.trim() !== "";
  const hasDeliverable = input.format.trim() !== "" || input.quantity.trim() !== "";
  if (!hasSubject || !hasDeliverable) {
    return { status: "听不懂", silent: true, reply: "", cardId: "", stored: false };
  }

  const located = locate(profile, input);
  if (!located) {
    return {
      status: "未授权",
      silent: true,
      reply: "",
      cardId: "",
      stored: false,
    };
  }
  const messageAt = parseTime(input.messageAt) ?? now;
  if (messageAt.getTime() < located.conversation.authorizedAtMs) {
    return { status: "未授权", silent: true, reply: "", cardId: "", stored: false };
  }

  const deadline = parseTime(input.deadline);
  const existing = findExisting(state, input, deadline);
  if (existing) {
    const label = existing.cardId || "无卡号";
    return {
      status: existing.status,
      silent: false,
      reply: `这条推广已经在台账里（${label}，${existing.status}），不再发第二张卡。`,
      cardId: existing.cardId,
      stored: false,
    };
  }

  const heardAt = now.toISOString();
  const base = blankRow(input, located.watch.assistantWechat, heardAt, deadline);
  const veto = vetoReason(input, profile);
  if (veto) {
    base.status = "已停止";
    base.reason = veto;
    state.rows.push(base);
    return { status: "已停止", silent: true, reply: "", cardId: "", stored: true };
  }

  const accounts = located.accounts.filter((account) => account.acceptCategories.length > 0);
  const passed: Account[] = [];
  let firstFail = "没有号参加筛选";
  for (const account of accounts) {
    const reason = accountFail(account, input, deadline, now, state, profile);
    if (reason) {
      if (passed.length === 0 && firstFail === "没有号参加筛选") firstFail = `${account.name}：${reason}`;
    } else {
      passed.push(account);
    }
  }
  if (passed.length === 0) {
    base.status = "不适合";
    base.reason = firstFail;
    state.rows.push(base);
    return { status: "不适合", silent: true, reply: "", cardId: "", stored: true };
  }

  const ranked = rank(passed, input, state, now, profile);
  const recommended = ranked[0];
  if (!recommended) {
    base.status = "不适合";
    base.reason = firstFail;
    state.rows.push(base);
    return { status: "不适合", silent: true, reply: "", cardId: "", stored: true };
  }
  const alternates = ranked.slice(1);
  const packet = buildPacket(recommended, input);
  if (!packet.ok) {
    base.status = "已停止";
    base.reason = packet.reason;
    base.recommendedAccount = recommended.name;
    state.rows.push(base);
    return { status: "已停止", silent: true, reply: "", cardId: "", stored: true };
  }

  const route = humanRoute(input) ? "human" : "form";
  if (route === "form" && !input.applyUrl.trim().toLowerCase().startsWith("https://")) {
    base.status = "已停止";
    base.reason = "公开表单没有 https 链接";
    base.recommendedAccount = recommended.name;
    state.rows.push(base);
    return { status: "已停止", silent: true, reply: "", cardId: "", stored: true };
  }

  base.recommendedAccount = recommended.name;
  base.alternateAccounts = alternates.map((account) => account.name);
  base.route = route;
  base.packet = packet.text;
  base.why = whyLine(recommended, input, state, now, profile);
  base.usedPhone = recommended.contacts.phone ?? "";
  base.usedAddress = recommended.contacts.address ?? "";
  base.needsReuseConfirm = needsReuse(state, base);
  base.cardId = nextCard(state);
  base.fingerprint = base.cardId;

  const day = dayKey(now, tz);
  const sent = state.cardsSent[day] ?? 0;
  if (sent >= 5) {
    base.status = "待发出";
    base.holdDate = day;
    base.reason = "今天已经发出 5 张确认卡";
    state.rows.push(base);
    return {
      status: "待发出",
      silent: false,
      reply: "今天的 5 张确认卡已经发完。这条留在待发出，明天再发。",
      cardId: base.cardId,
      stored: true,
    };
  }

  const expires = confirmExpiry(now, deadline);
  base.status = "待确认";
  base.cardSentAt = heardAt;
  base.confirmExpiresAt = expires.toISOString();
  state.cardsSent[day] = sent + 1;
  state.rows.push(base);
  return {
    status: "待确认",
    silent: false,
    reply: renderCard(base, recommended, input, tz),
    cardId: base.cardId,
    stored: true,
  };
}

async function confirmInto(
  state: State,
  text: string,
  now: Date,
  skipNetwork: boolean,
  persist: () => Promise<void>,
): Promise<GateReply> {
  const parsed = parseCommand(text);
  if (!parsed) {
    const pending = [...state.rows].reverse().find((row) => row.status === "待确认");
    if (pending && !pending.hintSent && /确认|报名|好|行|可以/.test(text)) {
      pending.hintSent = true;
      return {
        status: "待确认",
        silent: false,
        reply: `还不能报名。请回复「确认报名 ${pending.cardId}」或「跳过 ${pending.cardId}」。`,
        cardId: pending.cardId,
        stored: true,
      };
    }
    return { status: "未确认", silent: true, reply: "", cardId: "", stored: false };
  }
  const row = state.rows.find((item) => item.cardId === parsed.cardId);
  if (!row) {
    return {
      status: "未确认",
      silent: false,
      reply: `台账里没有 ${parsed.cardId}。`,
      cardId: parsed.cardId,
      stored: false,
    };
  }
  if (parsed.kind === "skip") {
    if (row.status !== "待确认") {
      return { status: row.status, silent: false, reply: `${row.cardId} 现在是${row.status}，不能跳过。`, cardId: row.cardId, stored: false };
    }
    row.status = "已跳过";
    row.reason = "达人跳过";
    return { status: "已跳过", silent: false, reply: `已跳过 ${row.cardId}`, cardId: row.cardId, stored: true };
  }
  if (parsed.kind === "reuse") {
    if (row.status !== "待确认" || !row.needsReuseConfirm) {
      return { status: row.status, silent: false, reply: `${row.cardId} 现在不用回答是否仍使用联系方式。`, cardId: row.cardId, stored: false };
    }
    row.reuseConfirmed = true;
    return {
      status: "待确认",
      silent: false,
      reply: `已记下仍使用原联系方式。若要报名，请再回复「确认报名 ${row.cardId}」。`,
      cardId: row.cardId,
      stored: true,
    };
  }
  if (parsed.kind === "switch") {
    return switchAccount(state, row, parsed.account, now);
  }
  if (parsed.kind === "again") {
    return reopen(state, row, now);
  }
  return acceptConfirm(state, row, now, skipNetwork, persist);
}

function switchAccount(state: State, row: Row, accountName: string, now: Date): GateReply {
  if (row.status !== "待确认") {
    return { status: row.status, silent: false, reply: `${row.cardId} 已经不在待确认，不能改号。`, cardId: row.cardId, stored: false };
  }
  if (!row.alternateAccounts.includes(accountName)) {
    return {
      status: "待确认",
      silent: false,
      reply: `${accountName} 不在 ${row.cardId} 的可改用列表里。`,
      cardId: row.cardId,
      stored: false,
    };
  }
  const profile = state.profile;
  if (!profile) {
    return { status: "偏好未完成", silent: false, reply: "偏好还没填完。", cardId: row.cardId, stored: false };
  }
  const account = profile.accounts.find((item) => item.name === accountName);
  if (!account) {
    return { status: "已停止", silent: false, reply: `没有这个号：${accountName}`, cardId: row.cardId, stored: false };
  }
  const deadline = parseTime(row.extracted.deadline);
  const reason = accountFail(account, row.extracted, deadline, now, state, profile);
  if (reason) {
    return { status: "待确认", silent: false, reply: `${accountName} 现在不过关：${reason}`, cardId: row.cardId, stored: false };
  }
  const packet = buildPacket(account, row.extracted);
  if (!packet.ok) {
    return { status: "待确认", silent: false, reply: `${accountName} 的报名包不齐：${packet.reason}`, cardId: row.cardId, stored: false };
  }
  row.status = "已停止";
  row.reason = "达人在确认前改号，旧卡作废";
  const watch = profile.watches.find((item) => item.accountNames.includes(account.name));
  const next = blankRow(row.extracted, watch?.assistantWechat || row.assistantWechat, now.toISOString(), deadline);
  next.cardId = nextCard(state);
  next.fingerprint = next.cardId;
  next.status = "待确认";
  next.recommendedAccount = account.name;
  next.alternateAccounts = [row.recommendedAccount, ...row.alternateAccounts.filter((name) => name !== account.name)];
  next.route = humanRoute(row.extracted) ? "human" : "form";
  next.packet = packet.text;
  next.why = whyLine(account, row.extracted, state, now, profile);
  next.usedPhone = account.contacts.phone ?? "";
  next.usedAddress = account.contacts.address ?? "";
  next.needsReuseConfirm = needsReuse(state, next);
  next.cardSentAt = now.toISOString();
  next.confirmExpiresAt = confirmExpiry(now, deadline).toISOString();
  next.linkKey = row.linkKey;
  next.tupleKey = row.tupleKey;
  state.rows.push(next);
  const tz = profile.timezone || "Asia/Shanghai";
  return {
    status: "待确认",
    silent: false,
    reply: `旧卡 ${row.cardId} 已作废。\n${renderCard(next, account, row.extracted, tz)}`,
    cardId: next.cardId,
    stored: true,
  };
}

function reopen(state: State, row: Row, now: Date): GateReply {
  if (row.status === "已提交") {
    return { status: "已提交", silent: false, reply: `${row.cardId} 已经提交过，不会再交一次。`, cardId: row.cardId, stored: false };
  }
  if (!["确认已失效", "已停止", "不适合", "待达人发送"].includes(row.status)) {
    return { status: row.status, silent: false, reply: `${row.cardId} 现在是${row.status}，不用再看一次。`, cardId: row.cardId, stored: false };
  }
  const profile = state.profile;
  if (!profile) {
    return { status: "偏好未完成", silent: false, reply: "偏好还没填完。", cardId: row.cardId, stored: false };
  }
  const account = profile.accounts.find((item) => item.name === row.recommendedAccount);
  if (!account) {
    return { status: "已停止", silent: false, reply: "原来的号已经不在偏好里。", cardId: row.cardId, stored: false };
  }
  const deadline = parseTime(row.extracted.deadline);
  const reason = accountFail(account, row.extracted, deadline, now, state, profile);
  if (reason) {
    return { status: "不适合", silent: false, reply: `再看一次仍不过关：${reason}`, cardId: row.cardId, stored: false };
  }
  const packet = buildPacket(account, row.extracted);
  if (!packet.ok) {
    return { status: "已停止", silent: false, reply: `报名包仍不齐：${packet.reason}`, cardId: row.cardId, stored: false };
  }
  const next = blankRow(row.extracted, row.assistantWechat, now.toISOString(), deadline);
  next.cardId = nextCard(state);
  next.fingerprint = next.cardId;
  next.status = "待确认";
  next.recommendedAccount = account.name;
  next.alternateAccounts = row.alternateAccounts;
  next.route = row.route || (humanRoute(row.extracted) ? "human" : "form");
  next.packet = packet.text;
  next.why = whyLine(account, row.extracted, state, now, profile);
  next.usedPhone = account.contacts.phone ?? "";
  next.usedAddress = account.contacts.address ?? "";
  next.cardSentAt = now.toISOString();
  next.confirmExpiresAt = confirmExpiry(now, deadline).toISOString();
  next.linkKey = "";
  next.tupleKey = "";
  state.rows.push(next);
  const tz = profile.timezone || "Asia/Shanghai";
  return {
    status: "待确认",
    silent: false,
    reply: renderCard(next, account, row.extracted, tz),
    cardId: next.cardId,
    stored: true,
  };
}

async function acceptConfirm(
  state: State,
  row: Row,
  now: Date,
  skipNetwork: boolean,
  persist: () => Promise<void>,
): Promise<GateReply> {
  if (row.status === "已提交") {
    return {
      status: "已提交",
      silent: false,
      reply: `${row.cardId} 已经提交过。回执：${row.receipt || "无"}`,
      cardId: row.cardId,
      stored: false,
    };
  }
  if (row.status === "提交中" || row.noResubmit) {
    row.status = "已停止";
    row.noResubmit = true;
    row.reason = row.reason || "这一卡号不再代提交";
    return { status: "已停止", silent: false, reply: `${row.cardId} 已停止。${row.reason}。还想报请回复「再看一次 ${row.cardId}」。`, cardId: row.cardId, stored: true };
  }
  if (row.status !== "待确认") {
    return { status: row.status, silent: false, reply: `${row.cardId} 现在是${row.status}，不能确认报名。`, cardId: row.cardId, stored: false };
  }
  if (row.needsReuseConfirm && !row.reuseConfirmed) {
    return {
      status: "待确认",
      silent: false,
      reply: `先回复「仍使用 ${row.cardId}」。这条要用的手机或地址，和另一条推广相同。`,
      cardId: row.cardId,
      stored: false,
    };
  }
  const profile = state.profile;
  const account = profile?.accounts.find((item) => item.name === row.recommendedAccount);
  if (!profile || !account) {
    row.status = "已停止";
    row.reason = "确认时号已经不在偏好里";
    return { status: "已停止", silent: false, reply: `${row.cardId} 已停止。${row.reason}`, cardId: row.cardId, stored: true };
  }
  const deadline = parseTime(row.extracted.deadline);
  const reason = accountFail(account, row.extracted, deadline, now, state, profile);
  if (reason) {
    row.status = "已停止";
    row.reason = `确认后复查不过关：${reason}`;
    return { status: "已停止", silent: false, reply: `${row.cardId} 已停止。${row.reason}。还想报请回复「再看一次 ${row.cardId}」。`, cardId: row.cardId, stored: true };
  }
  row.confirmedAt = now.toISOString();
  if (row.route === "human") {
    row.status = "待达人发送";
    row.reason = "要在微信里对品牌方说话，助理不代发";
    return {
      status: "待达人发送",
      silent: false,
      reply: humanHandOff(row),
      cardId: row.cardId,
      stored: true,
    };
  }
  if (skipNetwork) {
    row.status = "已停止";
    row.reason = "这次环境不代提交";
    row.noResubmit = true;
    return { status: "已停止", silent: false, reply: `${row.cardId} 已停止。这次没有向报名页提交。`, cardId: row.cardId, stored: true };
  }
  row.status = "提交中";
  await persist();
  const outcome = await submitPublicForm(row.extracted.applyUrl, packetFields(account, row));
  if (outcome.ok) {
    row.status = "已提交";
    row.submittedAt = now.toISOString();
    row.receipt = outcome.receipt;
    row.noResubmit = true;
    return {
      status: "已提交",
      silent: false,
      reply: submittedReply(row, account),
      cardId: row.cardId,
      stored: true,
    };
  }
  row.status = outcome.status;
  row.reason = outcome.reason;
  row.noResubmit = outcome.noResubmit;
  const nextStep = outcome.noResubmit ? `还想报请回复「再看一次 ${row.cardId}」。` : "";
  if (outcome.status === "待达人发送") {
    return { status: "待达人发送", silent: false, reply: `${humanHandOff(row)}\n没有代交：${outcome.reason}`, cardId: row.cardId, stored: true };
  }
  return { status: "已停止", silent: false, reply: `${row.cardId} 已停止。${outcome.reason}。${nextStep}`, cardId: row.cardId, stored: true };
}

function humanHandOff(row: Row): string {
  const where = row.route === "human"
    ? `发到已授权对话「${row.sourceConversation}」里那条通告下面，或品牌方指定的微信。助理不会代发。`
    : "按报名页上的方式，由你自己提交。";
  return [`待达人发送 ${row.cardId}`, `为什么没有代发：助理的微信号不是达人的号。`, `发到哪里：${where}`, "可复制正文：", row.packet].join("\n");
}

function submittedReply(row: Row, account: Account): string {
  return [
    `已提交 ${row.cardId}`,
    `用的号：${account.platform} · ${account.name}`,
    `提交时间：${row.submittedAt}`,
    `回执：${row.receipt}`,
    `实际填写：${row.packet}`,
  ].join("\n");
}

function renderCard(row: Row, account: Account, input: NoticeInput, timeZone: string): string {
  const deadline = parseTime(input.deadline);
  const when = deadline ? `${formatWhen(deadline, timeZone)}（北京时间）` : "没听清";
  const fee = feeLabel(input);
  const work = [input.platform, input.format, input.quantity].filter(Boolean).join(" ");
  const alternates = row.alternateAccounts.length > 0 ? row.alternateAccounts.join("、") : "无";
  const path = row.route === "human"
    ? "交给你自己发出，助理不在群里代回，也不私聊品牌方"
    : `代提交公开表单 ${input.applyUrl}`;
  const lines = [
    `待确认 ${row.cardId}`,
    `来源：${input.sourceConversation || "你转发给助理的"}`,
    `品牌：${input.brand || "没听清"}`,
    `产品：${input.product || "没听清"}`,
    `要做：${work || "没听清"}`,
    `费用：${fee}`,
    `截止：${when}`,
    `建议用号：${account.platform} · ${account.name}`,
    `可改用：${alternates}`,
    `为什么：${row.why}`,
    `确认后：${path}`,
    `将填写：${shownFields(account, input)}`,
  ];
  if (row.needsReuseConfirm) {
    lines.push(`这条要用的手机或地址和另一条推广相同。请先回复「仍使用 ${row.cardId}」，再确认。`);
  }
  lines.push(`请在这个单聊回复「确认报名 ${row.cardId}」或「跳过 ${row.cardId}」`);
  lines.push(`换号请回复「改用 账号名 ${row.cardId}」`);
  return lines.join("\n");
}

function shownFields(account: Account, input: NoticeInput): string {
  const bits = ["主页链接", "账号名", "粉丝量级", "报名模板", feeLabel(input)];
  for (const kind of input.requiredContacts) {
    if (!account.authorizedContacts.includes(kind)) continue;
    const value = account.contacts[kind] ?? "";
    bits.push(`${CONTACT_LABEL[kind]}尾号 ${value.slice(-4)}`);
  }
  return bits.join("、");
}

function whyLine(account: Account, input: NoticeInput, state: State, now: Date, profile: Profile): string {
  const facts = [`类目在${account.name}愿意接的列表里`];
  if (input.feeAmount !== null) facts.push(`费用高于这个号 ${account.feeFloor} 元的底线`);
  else facts.push("对方写明纯寄样，且这个号接受纯寄样");
  const left = account.weeklyCap - confirmedThisWeek(state, account.name, now, profile.timezone || "Asia/Shanghai");
  facts.push(`本周这个号还能接 ${left} 条`);
  return facts.join("；");
}

function accountFail(
  account: Account,
  input: NoticeInput,
  deadline: Date | null,
  now: Date,
  state: State,
  profile: Profile,
): string | null {
  if (input.platform.trim()) {
    if (input.platform.trim() !== account.platform.trim()) return `推广平台是${input.platform}，这个号是${account.platform}`;
  } else if (input.format.trim() && !account.formats.includes(input.format.trim())) {
    return `这个号做不了${input.format}`;
  }
  const category = input.category.trim();
  if (!category || !account.acceptCategories.includes(category) || account.rejectCategories.includes(category)) {
    return category ? `类目「${category}」不在这个号愿意接的列表里` : "类目没听清";
  }
  const brand = input.brand.trim();
  if (!brand) return "品牌没抽出";
  if (profile.blockedBrands.includes(brand)) return `品牌在不接列表里`;
  if (input.commissionOnly && input.feeAmount === null) return "费用没听清";
  if (input.feeAmount === null) {
    if (!(input.sampleOnly && account.sampleOnly)) return "没有费用，且不是这个号接受的纯寄样";
  } else if (input.feeAmount < account.feeFloor) {
    return `费用 ${input.feeAmount} 低于这个号 ${account.feeFloor} 元的底线`;
  }
  if (input.followerMin !== null && input.followerMin > account.followers) {
    return `对方要粉丝 ${input.followerMin}，这个号自填 ${account.followers}`;
  }
  if (!deadline) return "没有截止时间";
  if (deadline.getTime() - now.getTime() <= 3 * 60 * 60 * 1000) return "截止离现在不足 3 小时";
  const tz = profile.timezone || "Asia/Shanghai";
  if (confirmedThisWeek(state, account.name, now, tz) >= account.weeklyCap) return "本周已确认的条数达到每周上限";
  if (recentBrand(state, account.name, brand, now, profile.brandCooldownDays || 30)) {
    return `这个号 ${profile.brandCooldownDays || 30} 天内已经接过${brand}`;
  }
  return null;
}

function vetoReason(input: NoticeInput, profile: Profile): string | null {
  const text = `${input.sourceText}\n${input.restrictions}`;
  const veto = text.match(VETO);
  if (veto) return `原文有「${veto[0]}」，不发确认卡`;
  for (const word of profile.blockedWords) {
    if (word.trim() && text.includes(word.trim())) return `原文有不接的词「${word.trim()}」`;
  }
  if (/医疗功效|金融收益|未成年人|面向未成年/.test(text)) return "原文要求医疗功效、金融收益或面向未成年人";
  return null;
}

function locate(profile: Profile, input: NoticeInput): { watch: Watch; conversation: Conversation & { authorizedAtMs: number }; accounts: Account[] } | null {
  const name = input.sourceConversation.trim();
  const found: Array<{ watch: Watch; conversation: Conversation }> = [];
  for (const watch of profile.watches) {
    const conversation = watch.conversations.find((item) => item.name === name);
    if (conversation) found.push({ watch, conversation });
  }
  const named = input.assistantWechat.trim();
  const chosen = found.find((item) => named !== "" && item.watch.assistantWechat === named) ?? (found.length === 1 ? found[0] : undefined);
  if (!chosen) return null;
  const authorizedAtMs = parseTime(chosen.conversation.authorizedAt)?.getTime();
  if (authorizedAtMs === undefined) return null;
  const accounts = profile.accounts.filter((account) => chosen.watch.accountNames.includes(account.name));
  return { watch: chosen.watch, conversation: { ...chosen.conversation, authorizedAtMs }, accounts };
}

function findExisting(state: State, input: NoticeInput, deadline: Date | null): Row | undefined {
  const link = linkKey(input.applyUrl);
  const tuple = tupleKey(input.brand, input.product, deadline);
  return state.rows.find((row) => (link !== "" && row.linkKey === link) || (tuple !== "" && row.tupleKey === tuple));
}

function blankRow(input: NoticeInput, assistantWechat: string, heardAt: string, deadline: Date | null): Row {
  return {
    fingerprint: "",
    linkKey: linkKey(input.applyUrl),
    tupleKey: tupleKey(input.brand, input.product, deadline),
    heardAt,
    assistantWechat,
    sourceConversation: input.sourceConversation,
    sourceText: input.sourceText,
    extracted: input,
    status: "待判定",
    reason: "",
    recommendedAccount: "",
    alternateAccounts: [],
    cardId: "",
    cardSentAt: "",
    confirmExpiresAt: "",
    confirmedAt: "",
    submittedAt: "",
    receipt: "",
    packet: "",
    route: "",
    why: "",
    needsReuseConfirm: false,
    reuseConfirmed: false,
    hintSent: false,
    noResubmit: false,
    holdDate: "",
    usedPhone: "",
    usedAddress: "",
  };
}

function rank(accounts: Account[], input: NoticeInput, state: State, now: Date, profile: Profile): Account[] {
  const tz = profile.timezone || "Asia/Shanghai";
  return [...accounts].sort((a, b) => {
    const exact = Number(b.category === input.category.trim()) - Number(a.category === input.category.trim());
    if (exact !== 0) return exact;
    const quota = remaining(b, state, now, tz) - remaining(a, state, now, tz);
    if (quota !== 0) return quota;
    return lastBrandAt(state, a.name, input.brand) - lastBrandAt(state, b.name, input.brand);
  });
}

function remaining(account: Account, state: State, now: Date, timeZone: string): number {
  return account.weeklyCap - confirmedThisWeek(state, account.name, now, timeZone);
}

function confirmedThisWeek(state: State, accountName: string, now: Date, timeZone: string): number {
  const start = startOfWeek(now, timeZone).getTime();
  return state.rows.filter((row) => {
    if (row.recommendedAccount !== accountName || !row.confirmedAt) return false;
    if (row.status === "已跳过" || row.status === "确认已失效") return false;
    return Date.parse(row.confirmedAt) >= start;
  }).length;
}

function recentBrand(state: State, accountName: string, brand: string, now: Date, days: number): boolean {
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000;
  return state.rows.some((row) => {
    if (row.recommendedAccount !== accountName || !row.confirmedAt) return false;
    if (norm(row.extracted.brand) !== norm(brand)) return false;
    if (row.status === "已跳过" || row.status === "确认已失效") return false;
    return Date.parse(row.confirmedAt) >= cutoff;
  });
}

function lastBrandAt(state: State, accountName: string, brand: string): number {
  let latest = 0;
  for (const row of state.rows) {
    if (row.recommendedAccount !== accountName || norm(row.extracted.brand) !== norm(brand) || !row.confirmedAt) continue;
    latest = Math.max(latest, Date.parse(row.confirmedAt));
  }
  return latest;
}

function needsReuse(state: State, row: Row): boolean {
  return state.rows.some((other) => {
    if (other.cardId === row.cardId || other.fingerprint === row.fingerprint) return false;
    if (!["待确认", "待发出", "已提交", "待达人发送", "提交中"].includes(other.status)) return false;
    const samePhone = row.usedPhone !== "" && row.usedPhone === other.usedPhone;
    const sameAddress = row.usedAddress !== "" && row.usedAddress === other.usedAddress;
    return samePhone || sameAddress;
  });
}

function buildPacket(account: Account, input: NoticeInput): { ok: true; text: string } | { ok: false; reason: string } {
  if (!templateOk(account.template)) return { ok: false, reason: "报名模板不能用" };
  for (const kind of input.requiredContacts) {
    if (!account.authorizedContacts.includes(kind) || !account.contacts[kind]?.trim()) {
      return { ok: false, reason: `对方要${CONTACT_LABEL[kind]}，这个号没有授权` };
    }
  }
  return { ok: true, text: packetText(account, input) };
}

function packetText(account: Account, input: NoticeInput): string {
  const intro = account.template.replaceAll("{品牌}", input.brand.trim()).replaceAll("{产品}", input.product.trim());
  const parts = [
    account.name,
    account.platform,
    account.homepage,
    String(account.followers),
    intro,
    input.sampleOnly && input.feeAmount === null ? "纯寄样" : (input.feeText.trim() || (input.feeAmount !== null ? `${input.feeAmount} 元` : "")),
  ];
  for (const kind of input.requiredContacts) {
    const value = account.contacts[kind];
    if (value) parts.push(value);
  }
  return parts.filter(Boolean).join("\n");
}

function packetFields(account: Account, row: Row): Record<string, string> {
  return {
    账号名: account.name,
    平台: account.platform,
    主页链接: account.homepage,
    粉丝量级: String(account.followers),
    报名正文: row.packet,
    费用: feeLabel(row.extracted),
  };
}

function templateOk(template: string): boolean {
  if (!template.includes("{品牌}") || !template.includes("{产品}")) return false;
  const leftovers = template.replaceAll("{品牌}", "").replaceAll("{产品}", "");
  return !/\{[^{}]+\}/.test(leftovers);
}

function humanRoute(input: NoticeInput): boolean {
  if (input.replyMode === "group" || input.replyMode === "dm_brand") return true;
  if (/不要在群里|不用在群里|不要私聊/.test(input.sourceText)) return false;
  return /请在群里回复|群内接龙|私聊品牌方|加品牌方微信/.test(input.sourceText);
}

function feeLabel(input: NoticeInput): string {
  if (input.feeAmount !== null) {
    const sample = input.sampleOnly ? "，先寄样" : "";
    return `${input.feeAmount} 元${sample}`;
  }
  if (input.sampleOnly) return "纯寄样";
  return input.feeText.trim() || "没听清";
}

function confirmExpiry(now: Date, deadline: Date | null): Date {
  const day = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  if (!deadline) return day;
  const before = new Date(deadline.getTime() - 3 * 60 * 60 * 1000);
  return before.getTime() < day.getTime() ? before : day;
}

function expireCards(state: State, now: Date): void {
  for (const row of state.rows) {
    if (row.status !== "待确认" || !row.confirmExpiresAt) continue;
    if (Date.parse(row.confirmExpiresAt) <= now.getTime()) {
      row.status = "确认已失效";
      row.reason = "确认已超过有效期";
    }
  }
}

function nextCard(state: State): string {
  state.cardSeq += 1;
  return `A-${state.cardSeq}`;
}

function linkKey(url: string): string {
  const trimmed = url.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return norm(trimmed);
}

function tupleKey(brand: string, product: string, deadline: Date | null): string {
  if (!brand.trim() || !product.trim() || !deadline) return "";
  return `${norm(brand)}|${norm(product)}|${deadline.toISOString()}`;
}

function norm(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, "");
}

function parseTime(value: string): Date | null {
  const text = value.trim();
  if (!text || !/(?:z|Z|[+-]\d{2}:\d{2})$/.test(text)) return null;
  const parsed = Date.parse(text);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed);
}

function isCommand(text: string): boolean {
  return parseCommand(text.trim()) !== null;
}

function parseCommand(text: string): { kind: "confirm" | "skip" | "switch" | "again" | "reuse"; cardId: string; account: string } | null {
  const confirm = text.match(/^确认报名\s+(A-\d+)$/);
  if (confirm?.[1]) return { kind: "confirm", cardId: confirm[1], account: "" };
  const skip = text.match(/^跳过\s+(A-\d+)$/);
  if (skip?.[1]) return { kind: "skip", cardId: skip[1], account: "" };
  const again = text.match(/^再看一次\s+(A-\d+)$/);
  if (again?.[1]) return { kind: "again", cardId: again[1], account: "" };
  const reuse = text.match(/^仍使用\s+(A-\d+)$/);
  if (reuse?.[1]) return { kind: "reuse", cardId: reuse[1], account: "" };
  const switched = text.match(/^改用\s+(\S+)\s+(A-\d+)$/);
  if (switched?.[1] && switched[2]) return { kind: "switch", cardId: switched[2], account: switched[1] };
  return null;
}

function dayKey(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

function startOfWeek(date: Date, timeZone: string): Date {
  const p = parts(date, timeZone);
  const index = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(p.weekday);
  const utc = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day) - Math.max(index, 0)));
  return new Date(utc.getTime() - tzOffset(utc, timeZone));
}

function formatWhen(date: Date, timeZone: string): string {
  const p = parts(date, timeZone);
  return `${Number(p.month)}月${Number(p.day)}日 ${p.hour}:${p.minute}`;
}

function parts(date: Date, timeZone: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const bag: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  if (bag.hour === "24") bag.hour = "00";
  return bag;
}

function tzOffset(date: Date, timeZone: string): number {
  const p = parts(date, timeZone);
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return asUtc - date.getTime();
}

type SubmitResult =
  | { ok: true; receipt: string }
  | { ok: false; status: "已停止" | "待达人发送"; reason: string; noResubmit: boolean };

export async function submitPublicForm(pageUrl: string, fields: Record<string, string>): Promise<SubmitResult> {
  let page: URL;
  try {
    page = new URL(pageUrl);
  } catch {
    return { ok: false, status: "已停止", reason: "报名链接不是网址", noResubmit: false };
  }
  if (page.protocol !== "https:" || blockedHost(page.hostname)) {
    return { ok: false, status: "已停止", reason: "只打开公网 https 报名页", noResubmit: false };
  }
  const controller = AbortSignal.timeout(8000);
  let response: Response;
  try {
    response = await fetch(page, { redirect: "manual", signal: controller, headers: { accept: "text/html" } });
  } catch {
    return { ok: false, status: "已停止", reason: "提交超时，还不能确定对方是否收到", noResubmit: true };
  }
  if (response.status >= 300 && response.status < 400) {
    return { ok: false, status: "待达人发送", reason: "报名页发生跳转，没有代交", noResubmit: true };
  }
  const html = await response.text();
  if (blocksForm(html)) {
    return { ok: false, status: "已停止", reason: "报名页要求登录、验证码、扫码、付款，或带有不能代承诺的条款", noResubmit: true };
  }
  const action = html.match(/<form[^>]*action=["']([^"']+)["']/i)?.[1];
  if (!/<form[\s>]/i.test(html) || !action) {
    return { ok: false, status: "待达人发送", reason: "打开后不是可代交的公开表单", noResubmit: true };
  }
  let target: URL;
  try {
    target = new URL(action, page);
  } catch {
    return { ok: false, status: "已停止", reason: "表单提交地址无效", noResubmit: true };
  }
  if (target.protocol !== "https:" || target.hostname !== page.hostname || blockedHost(target.hostname)) {
    return { ok: false, status: "已停止", reason: "表单要提交到另一个站点，没有代交", noResubmit: true };
  }
  try {
    const posted = await fetch(target, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields),
    });
    if (posted.status >= 300 && posted.status < 400) {
      return { ok: false, status: "已停止", reason: "提交后被跳转，还不能确定对方是否收到", noResubmit: true };
    }
    const receipt = (await posted.text()).replace(/\s+/g, " ").slice(0, 1500);
    if (!posted.ok && posted.status !== 200) {
      return { ok: false, status: "已停止", reason: `报名页返回 ${posted.status}，还不能确定对方是否收到`, noResubmit: true };
    }
    return { ok: true, receipt };
  } catch {
    return { ok: false, status: "已停止", reason: "提交超时，还不能确定对方是否收到", noResubmit: true };
  }
}

function blocksForm(html: string): boolean {
  return /验证码|扫码|付款|支付|captcha|违约金|保量|排他|type=["']password["']/i.test(html) || /登录/.test(html);
}

function blockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return true;
  const match = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
