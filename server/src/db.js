const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

let dbInstance = null;

function getDbPath() {
  const configured = process.env.DB_PATH || path.join(__dirname, "..", "data", "feeding.db");
  return path.resolve(configured);
}

function initDb(customPath) {
  if (dbInstance && !customPath) return dbInstance;
  const dbPath = customPath ? path.resolve(customPath) : getDbPath();
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS families (
      _id TEXT PRIMARY KEY,
      inviteCode TEXT NOT NULL,
      creatorOpenid TEXT NOT NULL DEFAULT '',
      memberOpenidsJson TEXT NOT NULL DEFAULT '[]',
      membersJson TEXT NOT NULL DEFAULT '[]',
      currentBabyId TEXT NOT NULL DEFAULT '',
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_families_inviteCode ON families(inviteCode);

    CREATE TABLE IF NOT EXISTS family_members_index (
      familyId TEXT NOT NULL,
      openid TEXT NOT NULL,
      PRIMARY KEY (familyId, openid)
    );
    CREATE INDEX IF NOT EXISTS idx_fmi_openid ON family_members_index(openid);

    CREATE TABLE IF NOT EXISTS babies (
      _id TEXT PRIMARY KEY,
      familyId TEXT NOT NULL,
      name TEXT NOT NULL,
      gender TEXT NOT NULL DEFAULT 'girl',
      birthDate TEXT NOT NULL,
      birthWeightKg REAL,
      birthHeightCm REAL,
      birthHeadCm REAL,
      avatarFileId TEXT NOT NULL DEFAULT '',
      createdAt INTEGER NOT NULL,
      updatedAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_babies_familyId ON babies(familyId, createdAt);

    CREATE TABLE IF NOT EXISTS care_logs (
      _id TEXT PRIMARY KEY,
      familyId TEXT NOT NULL,
      babyId TEXT NOT NULL,
      type TEXT NOT NULL,
      subType TEXT NOT NULL DEFAULT '',
      side TEXT NOT NULL DEFAULT '',
      amountMl REAL NOT NULL DEFAULT 0,
      durationMin REAL NOT NULL DEFAULT 0,
      foodName TEXT NOT NULL DEFAULT '',
      allergyStatus TEXT NOT NULL DEFAULT 'good',
      diaperType TEXT NOT NULL DEFAULT 'wet',
      poopColor TEXT NOT NULL DEFAULT 'yellow',
      supplementName TEXT NOT NULL DEFAULT '维生素D3',
      temperatureC REAL,
      note TEXT NOT NULL DEFAULT '',
      recordTime INTEGER NOT NULL,
      dateKey TEXT NOT NULL,
      authorOpenid TEXT NOT NULL DEFAULT '',
      authorRole TEXT NOT NULL DEFAULT '家人',
      createdAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_care_logs_day ON care_logs(familyId, babyId, dateKey, recordTime DESC);
    CREATE INDEX IF NOT EXISTS idx_care_logs_type_time ON care_logs(familyId, babyId, type, recordTime DESC);
    CREATE INDEX IF NOT EXISTS idx_care_logs_time ON care_logs(familyId, babyId, recordTime ASC);

    CREATE TABLE IF NOT EXISTS growth_milestones (
      _id TEXT PRIMARY KEY,
      familyId TEXT NOT NULL,
      babyId TEXT NOT NULL,
      recordKind TEXT NOT NULL DEFAULT 'measurement',
      recordDate TEXT NOT NULL,
      recordTime INTEGER NOT NULL,
      ageText TEXT NOT NULL DEFAULT '',
      heightCm REAL,
      weightKg REAL,
      headCm REAL,
      milestoneTag TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      photoFileIdsJson TEXT NOT NULL DEFAULT '[]',
      note TEXT NOT NULL DEFAULT '',
      authorOpenid TEXT NOT NULL DEFAULT '',
      authorRole TEXT NOT NULL DEFAULT '家人',
      createdAt INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_growth_query ON growth_milestones(familyId, babyId, recordKind, recordDate DESC, createdAt DESC);
  `);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

function syncFamilyMemberIndex(db, familyId, memberOpenids) {
  db.prepare("DELETE FROM family_members_index WHERE familyId = ?").run(familyId);
  const insert = db.prepare(
    "INSERT OR IGNORE INTO family_members_index (familyId, openid) VALUES (?, ?)"
  );
  for (const oid of Array.isArray(memberOpenids) ? memberOpenids : []) {
    if (oid) insert.run(familyId, String(oid));
  }
}

module.exports = {
  initDb,
  syncFamilyMemberIndex,
};
