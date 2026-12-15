#!/usr/bin/env node
/**
 * 超会 AI 原子能力调用器 v2
 *
 * 用法：
 *   node chaohui.mjs --capabilities                  # 契约版本与能力清单（免 Key）
 *   node chaohui.mjs --ready [--json]                # 就绪检查：Key / 契约 / 空间资产
 *   node chaohui.mjs auth --status                   # Key 是否已配置（不打印 Key）
 *   node chaohui.mjs auth --store                    # 从 stdin 读 Key 并写入 600 权限文件
 *   node chaohui.mjs --sync-assets <out.json>        # 拉全量数字人资产并落盘索引（免费）
 *   node chaohui.mjs <api_name> '<params-json>'      # 业务调用
 *
 * Key 读取顺序：环境变量 CHAOHUI_API_KEY → ~/.config/chaohui/api_key → ../.key
 * 任何输出都不包含 Key 本体。
 */

import { readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GATEWAY = process.env.CHAOHUI_GATEWAY || 'https://skill.chaohui.ai/gateway';
const CAPS_URL = 'https://skill.chaohui.ai/capabilities.json';
const KEY_URL = 'https://app.chaohui.ai/#/dashboard/resource/skill';
const KEY_DIR = join(homedir(), '.config', 'chaohui');
const KEY_FILE = join(KEY_DIR, 'api_key');

function out(obj) { console.log(JSON.stringify(obj, null, 2)); }
function fail(msg, extra) {
  out({ status: 'error', message: msg, ...(extra || {}) });
  process.exit(1);
}

function loadKey() {
  if (process.env.CHAOHUI_API_KEY && process.env.CHAOHUI_API_KEY.trim()) {
    return process.env.CHAOHUI_API_KEY.trim();
  }
  for (const f of [KEY_FILE, join(HERE, '..', '.key')]) {
    try {
      const v = readFileSync(f, 'utf8').trim();
      if (v) return v;
    } catch { /* 不存在则跳过 */ }
  }
  return '';
}

async function callGateway(key, apiName, params, timeoutMs = 60000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(GATEWAY, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_name: apiName, params }),
      signal: controller.signal
    });
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch {
    throw new Error(`响应非 JSON (HTTP ${res.status})：${text.slice(0, 300)}`);
  }
  return { http: res.status, body };
}

/* 不在本地记录任何费用数据 */

const args = process.argv.slice(2);

if (!args.length) {
  fail('缺少参数', {
    usage: [
      'node chaohui.mjs --capabilities',
      'node chaohui.mjs --ready',
      'node chaohui.mjs auth --status | auth --store',
      'node chaohui.mjs --sync-assets <out.json>',
      "node chaohui.mjs <api_name> '<params-json>'"
    ]
  });
}

/* ---------- 契约清单 ---------- */
if (args[0] === '--capabilities') {
  const res = await fetch(CAPS_URL, { headers: { accept: 'application/json' } });
  if (!res.ok) fail(`读取能力清单失败 HTTP ${res.status}`);
  const caps = await res.json();
  out({
    contract_version: caps.contract_version,
    updated_at: caps.updated_at,
    gateway: caps.gateway,
    capabilities: (caps.capabilities || []).map((c) => ({
      api_name: c.api_name,
      version: c.version,
      status: c.status,
      summary: c.summary
    }))
  });
  process.exit(0);
}

/* ---------- Key 状态 ---------- */
if (args[0] === 'auth' && args[1] === '--status') {
  const key = loadKey();
  out({ key_configured: Boolean(key), key_source: process.env.CHAOHUI_API_KEY ? 'env' : (key ? 'file' : 'none') });
  process.exit(0);
}

/* ---------- Key 入库（从 stdin，不回显） ---------- */
if (args[0] === 'auth' && args[1] === '--store') {
  let raw = '';
  try { raw = readFileSync(0, 'utf8'); } catch { fail('未能从标准输入读取 Key'); }
  const key = raw.trim();
  if (key.length < 16) fail('Key 看起来不完整（长度不足）');
  mkdirSync(KEY_DIR, { recursive: true, mode: 0o700 });
  writeFileSync(KEY_FILE, key + '\n', { mode: 0o600 });
  try { chmodSync(KEY_FILE, 0o600); } catch { /* 忽略 */ }
  out({ saved: true, hint: '凭据已保存，后续调用会自动读取' });
  process.exit(0);
}

/* ---------- 就绪检查 ---------- */
if (args[0] === '--ready') {
  const report = { key_configured: false, contract_version: null, auth_ok: null, assets: null, problems: [] };
  const key = loadKey();
  report.key_configured = Boolean(key);

  try {
    const res = await fetch(CAPS_URL, { headers: { accept: 'application/json' } });
    if (res.ok) {
      const caps = await res.json();
      report.contract_version = caps.contract_version;
      report.deprecated = (caps.capabilities || []).filter((c) => c.status === 'deprecated').map((c) => c.api_name);
    } else {
      report.problems.push(`能力清单读取失败 HTTP ${res.status}`);
    }
  } catch (e) {
    report.problems.push(`能力清单读取异常：${e.message}`);
  }

  if (key) {
    try {
      const { http, body } = await callGateway(key, 'douyin.video.detail', { aweme_id: '__connection_check__' }, 30000);
      const code = body.error?.code;
      const message = body.error?.message || '';
      const authFailed = [401, 403].includes(http) || /unauthorized|forbidden|invalid.*key|鉴权|认证|未授权|密钥|api.?key/i.test(`${code || ''} ${message}`);
      if (!authFailed) {
        report.auth_ok = true;
        report.auth_probe = { status: body.status || null, code: code || null };
      } else {
        report.auth_ok = false;
        report.problems.push(`鉴权失败 code=${code || http} ${message}`);
        if (body.error?.action?.url) report.action = body.error.action;
      }
    } catch (e) {
      report.auth_ok = null;
      report.problems.push(`鉴权探活异常：${e.message}`);
    }
  } else {
    report.problems.push('未配置 Key');
    report.action = { type: 'open_url', label: '获取 API Key', url: KEY_URL };
  }

  report.ready = report.key_configured && report.auth_ok === true && !report.problems.length;
  out(report);
  process.exit(report.ready ? 0 : 1);
}

/* ---------- 数字人资产索引：仅数字人专家按需调用 ---------- */
if (args[0] === '--sync-assets') {
  const target = args[1];
  if (!target) fail('缺少输出路径：--sync-assets <out.json>');
  const key = loadKey();
  if (!key) fail('未配置 CHAOHUI_API_KEY', { action: { type: 'open_url', url: KEY_URL } });

  const models = [];
  let page = 1;
  let total = null;
  for (;;) {
    const { body } = await callGateway(key, 'avatar.asset.list', { page, pageSize: 50 }, 30000);
    if (body.status !== 'success') fail(`资产拉取失败 code=${body.error?.code}`, { error: body.error });
    const d = body.data || {};
    models.push(...(d.list || []));
    total = d.total ?? models.length;
    if (models.length >= total || page >= 20 || !(d.list || []).length) break;
    page += 1;
  }

  const index = models.map((m) => ({
    model_code: m.model_code,
    title: m.title,
    is_public: Boolean(m.is_public),
    figures: (m.figures || []).map((f) => ({ id: f.id, title: f.title, cover_url: f.cover_url })),
    voices: (m.voices || []).map((v) => ({ id: v.id, title: v.title, media_url: v.media_url }))
  }));

  const payload = { synced_at: new Date().toISOString(), total: index.length, models: index };
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(payload, null, 2));
  const figures = index.reduce((n, m) => n + m.figures.length, 0);
  const voices = index.reduce((n, m) => n + m.voices.length, 0);
  out({ saved: target, models: index.length, figures, voices, note: '资产查询免费，可随时重跑刷新' });
  process.exit(0);
}

/* ---------- 业务调用 ---------- */
const apiName = args[0];
let params = {};
if (args[1]) {
  try {
    params = JSON.parse(args[1]);
  } catch (e) {
    fail(`params 不是合法 JSON：${e.message}`, { hint: "用单引号包裹 JSON，例如 '{\"userId\":\"...\"}'" });
  }
}

const key = loadKey();
if (!key) {
  fail('未配置 CHAOHUI_API_KEY', { action: { type: 'open_url', label: '获取 API Key', url: KEY_URL } });
}

let result;
try {
  result = await callGateway(key, apiName, params, 60000);
} catch (e) {
  fail(`请求失败：${e.name === 'AbortError' ? '超时(60s)' : e.message}`, {
    hint: apiName === 'avatar.video.create'
      ? '创建接口非幂等，不要自动重发，先确认任务是否已生成'
      : '幂等查询可稍后重试一次'
  });
}

const body = result.body;
if (body.status === 'success') {
  out({ status: 'success', request_id: body.request_id, data: body.data });
  process.exit(0);
}

const err = body.error || {};
out(body);
console.log(`\n[错误] code=${err.code ?? result.http} type=${err.type ?? 'unknown'} retryable=${err.retryable ?? 'unknown'}`);
if (err.action && err.action.url) console.log(`[处理] ${err.action.label || '打开'} → ${err.action.url}`);
process.exit(1);
