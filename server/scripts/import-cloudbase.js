#!/usr/bin/env node
/**
 * 将微信云开发导出的 JSON / JSON Lines（每行一个 JSON 对象）无损导入 SQLite。
 *
 * 默认读取目录：server/migration/
 *   - families.json
 *   - babies.json
 *   - care_logs.json
 *   - growth_milestones.json
 *
 * 用法：
 *   node scripts/import-cloudbase.js [导出目录路径]
 */
try {
  require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
} catch (e) {
  // allow running standalone without node_modules installed
}
const fs = require("fs");
const path = require("path");
const { initDb, syncFamilyMemberIndex } = require("../src/db");

const exportDir = path.resolve(process.argv[2] || path.join(__dirname, "..", "migration"));

function unwrapTs(val, fallback = 0) {
  if (val === null || val === undefined || val === "") return fallback;
  if (typeof val === "number") return val;
  if (typeof val === "object" && val.$date) return Number(val.$date) || fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function unwrapNum(val) {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function readJsonOrJsonl(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  }
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function runImport() {
  if (!fs.existsSync(exportDir)) {
    console.error(`[ERROR] 导出目录不存在: ${exportDir}`);
    console.error("请先从微信开发者工具 -> 云开发控制台 -> 数据库 导出 4 个集合的 JSON 文件到该目录。");
    process.exit(1);
  }

  const db = initDb();
  const families = readJsonOrJsonl(path.join(exportDir, "families.json"));
  const babies = readJsonOrJsonl(path.join(exportDir, "babies.json"));
  const careLogs = readJsonOrJsonl(path.join(exportDir, "care_logs.json"));
  const growth = readJsonOrJsonl(path.join(exportDir, "growth_milestones.json"));

  const insertFamily = db.prepare(
    `INSERT OR REPLACE INTO families
     (_id, inviteCode, creatorOpenid, memberOpenidsJson, membersJson, currentBabyId, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const f of families) {
    const memberOpenids = Array.isArray(f.memberOpenids) ? f.memberOpenids : [];
    const members = Array.isArray(f.members) ? f.members : [];
    insertFamily.run(
      String(f._id),
      String(f.inviteCode || ""),
      String(f.creatorOpenid || ""),
      JSON.stringify(memberOpenids),
      JSON.stringify(members),
      String(f.currentBabyId || ""),
      unwrapTs(f.createdAt, Date.now()),
      unwrapTs(f.updatedAt, Date.now())
    );
    syncFamilyMemberIndex(db, String(f._id), memberOpenids);
  }

  const insertBaby = db.prepare(
    `INSERT OR REPLACE INTO babies
     (_id, familyId, name, gender, birthDate, birthWeightKg, birthHeightCm, birthHeadCm, avatarFileId, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const b of babies) {
    insertBaby.run(
      String(b._id),
      String(b.familyId || ""),
      String(b.name || "宝宝"),
      b.gender === "boy" ? "boy" : "girl",
      String(b.birthDate || ""),
      unwrapNum(b.birthWeightKg),
      unwrapNum(b.birthHeightCm),
      unwrapNum(b.birthHeadCm),
      String(b.avatarFileId || ""),
      unwrapTs(b.createdAt, Date.now()),
      unwrapTs(b.updatedAt, Date.now())
    );
  }

  const insertLog = db.prepare(
    `INSERT OR REPLACE INTO care_logs
     (_id, familyId, babyId, type, subType, side, amountMl, durationMin, foodName, allergyStatus, diaperType, poopColor, supplementName, temperatureC, note, recordTime, dateKey, authorOpenid, authorRole, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const l of careLogs) {
    insertLog.run(
      String(l._id),
      String(l.familyId || ""),
      String(l.babyId || ""),
      String(l.type || "feeding"),
      String(l.subType || ""),
      String(l.side || ""),
      Number(l.amountMl || 0),
      Number(l.durationMin || 0),
      String(l.foodName || ""),
      String(l.allergyStatus || "good"),
      String(l.diaperType || "wet"),
      String(l.poopColor || "yellow"),
      String(l.supplementName || "维生素D3"),
      unwrapNum(l.temperatureC),
      String(l.note || ""),
      unwrapTs(l.recordTime, Date.now()),
      String(l.dateKey || ""),
      String(l.authorOpenid || ""),
      String(l.authorRole || "家人"),
      unwrapTs(l.createdAt, Date.now())
    );
  }

  const insertGrowth = db.prepare(
    `INSERT OR REPLACE INTO growth_milestones
     (_id, familyId, babyId, recordKind, recordDate, recordTime, ageText, heightCm, weightKg, headCm, milestoneTag, title, content, photoFileIdsJson, note, authorOpenid, authorRole, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const g of growth) {
    insertGrowth.run(
      String(g._id),
      String(g.familyId || ""),
      String(g.babyId || ""),
      String(g.recordKind || "measurement"),
      String(g.recordDate || ""),
      unwrapTs(g.recordTime, Date.now()),
      String(g.ageText || ""),
      unwrapNum(g.heightCm),
      unwrapNum(g.weightKg),
      unwrapNum(g.headCm),
      String(g.milestoneTag || ""),
      String(g.title || ""),
      String(g.content || ""),
      JSON.stringify(Array.isArray(g.photoFileIds) ? g.photoFileIds : []),
      String(g.note || ""),
      String(g.authorOpenid || ""),
      String(g.authorRole || "家人"),
      unwrapTs(g.createdAt, Date.now())
    );
  }

  console.log("[IMPORT SUCCESS]");
  console.log(`  families:          ${families.length}`);
  console.log(`  babies:            ${babies.length}`);
  console.log(`  care_logs:         ${careLogs.length}`);
  console.log(`  growth_milestones: ${growth.length}`);
}

runImport();
