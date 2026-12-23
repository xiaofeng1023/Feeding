const crypto = require("crypto");
const { syncFamilyMemberIndex } = require("./db");

const MAX_FAMILY_MEMBERS = 12;

function ok(data, message = "ok") {
  return { code: 0, message, data };
}

function fail(message, code = -1) {
  return { code, message: String(message || "操作失败"), data: null };
}

function newId() {
  return crypto.randomBytes(16).toString("hex");
}

function clampText(val, maxLen = 120) {
  return String(val || "").trim().slice(0, maxLen);
}

function safeJsonParse(str, fallback) {
  try {
    return JSON.parse(str);
  } catch (e) {
    return fallback;
  }
}

function getBeijingDateKey(ts = Date.now()) {
  const d = new Date(ts + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseDateKeyToRange(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
  if (!match) {
    return parseDateKeyToRange(getBeijingDateKey());
  }
  const y = Number(match[1]);
  const m = Number(match[2]) - 1;
  const d = Number(match[3]);
  const startTs = Date.UTC(y, m, d, 0, 0, 0) - 8 * 3600 * 1000;
  const endTs = startTs + 24 * 3600 * 1000 - 1;
  return { dateKey: `${match[1]}-${match[2]}-${match[3]}`, startTs, endTs };
}

function generateInviteCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function computeAgeLabel(birthDateStr, refDateStr) {
  if (!birthDateStr) return "";
  const bParts = String(birthDateStr).split("-").map(Number);
  const rParts = String(refDateStr || getBeijingDateKey()).split("-").map(Number);
  if (bParts.length !== 3 || rParts.length !== 3) return "";
  const birthUtc = Date.UTC(bParts[0], bParts[1] - 1, bParts[2]);
  const refUtc = Date.UTC(rParts[0], rParts[1] - 1, rParts[2]);
  const totalDays = Math.floor((refUtc - birthUtc) / 86400000) + 1;
  if (totalDays <= 0) return "待出生";

  let years = rParts[0] - bParts[0];
  let months = rParts[1] - bParts[1];
  let days = rParts[2] - bParts[2];
  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(Date.UTC(rParts[0], rParts[1] - 1, 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const totalMonths = years * 12 + months;
  if (totalMonths === 0) return `出生第${totalDays}天`;
  if (totalMonths < 24) {
    return days > 0
      ? `${totalMonths}个月${days}天 · 第${totalDays}天`
      : `${totalMonths}个月整 · 第${totalDays}天`;
  }
  return `${years}岁${months > 0 ? months + "个月" : ""}${days > 0 ? days + "天" : ""}`;
}

function hydrateFamily(row) {
  if (!row) return null;
  return {
    _id: row._id,
    inviteCode: row.inviteCode,
    creatorOpenid: row.creatorOpenid,
    memberOpenids: safeJsonParse(row.memberOpenidsJson, []),
    members: safeJsonParse(row.membersJson, []),
    currentBabyId: row.currentBabyId || "",
    createdAt: Number(row.createdAt || 0),
    updatedAt: Number(row.updatedAt || 0),
  };
}

function hydrateGrowth(row) {
  if (!row) return null;
  const { photoFileIdsJson, ...rest } = row;
  return {
    ...rest,
    photoFileIds: safeJsonParse(photoFileIdsJson, []),
  };
}

function sanitizeFamilyForClient(family, callerOpenid) {
  if (!family) return null;
  const members = (Array.isArray(family.members) ? family.members : []).map((m, idx) => ({
    memberKey: `${idx}_${m.role || "member"}`,
    role: m.role || "家人",
    nickname: m.nickname || "",
    joinedAt: m.joinedAt || 0,
    isCreator: Boolean(family.creatorOpenid && m.openid === family.creatorOpenid),
    isMe: Boolean(callerOpenid && m.openid === callerOpenid),
  }));
  return {
    _id: family._id,
    inviteCode: family.inviteCode,
    currentBabyId: family.currentBabyId,
    members,
    createdAt: family.createdAt,
    updatedAt: family.updatedAt,
  };
}

function sanitizeDocForClient(doc, callerOpenid) {
  if (!doc) return null;
  const { authorOpenid, ...rest } = doc;
  return {
    ...rest,
    isMine: Boolean(callerOpenid && authorOpenid === callerOpenid),
  };
}

function getMemberFamily(db, openid, expectedFamilyId) {
  if (expectedFamilyId) {
    const row = db.prepare("SELECT * FROM families WHERE _id = ?").get(String(expectedFamilyId));
    const fam = hydrateFamily(row);
    if (!fam || !fam.memberOpenids.includes(openid)) return null;
    return fam;
  }
  const row = db
    .prepare(
      `SELECT f.* FROM families f
       INNER JOIN family_members_index idx ON f._id = idx.familyId
       WHERE idx.openid = ?
       ORDER BY f.updatedAt DESC
       LIMIT 1`
    )
    .get(openid);
  return hydrateFamily(row);
}

function resolveVerifiedBaby(db, family, requestedBabyId) {
  const targetId = String(requestedBabyId || family.currentBabyId || "").trim();
  if (!targetId) return null;
  const baby = db.prepare("SELECT * FROM babies WHERE _id = ? AND familyId = ?").get(targetId, family._id);
  return baby ? { ...baby } : null;
}

function createUniqueInviteCode(db) {
  for (let i = 0; i < 10; i += 1) {
    const code = generateInviteCode();
    const exist = db.prepare("SELECT 1 FROM families WHERE inviteCode = ?").get(code);
    if (!exist) return code;
  }
  return generateInviteCode();
}

function summarizeDayLogs(logs) {
  const summary = {
    totalMilkMl: 0,
    breastCount: 0,
    breastMinutes: 0,
    bottleCount: 0,
    solidCount: 0,
    feedingCount: 0,
    sleepMinutes: 0,
    sleepCount: 0,
    diaperWetCount: 0,
    diaperDirtyCount: 0,
    diaperTotalCount: 0,
    vitaminDDone: false,
    supplementNames: [],
    supplementLabel: "维生素D3",
    bathCount: 0,
    bathDone: false,
    latestTempC: null,
    roleCounts: {},
  };

  for (const item of logs) {
    const role = item.authorRole || "家人";
    summary.roleCounts[role] = (summary.roleCounts[role] || 0) + 1;

    if (item.type === "feeding") {
      summary.feedingCount += 1;
      if (item.subType === "breast") {
        summary.breastCount += 1;
        summary.breastMinutes += Number(item.durationMin || 0);
      } else if (item.subType === "formula" || item.subType === "bottle_breast") {
        summary.bottleCount += 1;
        summary.totalMilkMl += Number(item.amountMl || 0);
      } else if (item.subType === "solid") {
        summary.solidCount += 1;
      }
    } else if (item.type === "sleep") {
      summary.sleepCount += 1;
      summary.sleepMinutes += Number(item.durationMin || 0);
    } else if (item.type === "diaper") {
      summary.diaperTotalCount += 1;
      if (item.diaperType === "wet") summary.diaperWetCount += 1;
      else if (item.diaperType === "dirty") summary.diaperDirtyCount += 1;
      else if (item.diaperType === "both") {
        summary.diaperWetCount += 1;
        summary.diaperDirtyCount += 1;
      }
    } else if (item.type === "health") {
      if (item.subType === "vitamin_d") {
        summary.vitaminDDone = true;
        const sName = String(item.supplementName || "维生素D3").trim();
        if (sName && !summary.supplementNames.includes(sName)) {
          summary.supplementNames.push(sName);
        }
      } else if (item.subType === "bath") {
        summary.bathCount += 1;
        summary.bathDone = true;
      } else if (item.subType === "temp" && item.temperatureC && summary.latestTempC === null) {
        summary.latestTempC = Number(item.temperatureC);
      }
    }
  }
  if (summary.supplementNames.length > 0) {
    summary.supplementLabel = summary.supplementNames.join("、");
  }
  return summary;
}

function fetchLastStates(db, familyId, babyId) {
  const lastFeeding = db
    .prepare(
      "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND type = 'feeding' ORDER BY recordTime DESC LIMIT 1"
    )
    .get(familyId, babyId);
  const lastSleep = db
    .prepare(
      "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND type = 'sleep' ORDER BY recordTime DESC LIMIT 1"
    )
    .get(familyId, babyId);
  const lastDiaper = db
    .prepare(
      "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND type = 'diaper' ORDER BY recordTime DESC LIMIT 1"
    )
    .get(familyId, babyId);
  const lastBottle = db
    .prepare(
      "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND type = 'feeding' AND subType IN ('formula', 'bottle_breast') ORDER BY recordTime DESC LIMIT 1"
    )
    .get(familyId, babyId);
  const lastBreast = db
    .prepare(
      "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND type = 'feeding' AND subType = 'breast' ORDER BY recordTime DESC LIMIT 1"
    )
    .get(familyId, babyId);

  return {
    lastFeeding: sanitizeDocForClient(lastFeeding ? { ...lastFeeding } : null, ""),
    lastSleep: sanitizeDocForClient(lastSleep ? { ...lastSleep } : null, ""),
    lastDiaper: sanitizeDocForClient(lastDiaper ? { ...lastDiaper } : null, ""),
    lastBottleMl: lastBottle ? Number(lastBottle.amountMl || 120) : 120,
    lastBreastSide: lastBreast ? lastBreast.side || "left" : "",
    recommendedNextSide:
      lastBreast && lastBreast.side === "left"
        ? "right"
        : lastBreast && lastBreast.side === "right"
        ? "left"
        : "left",
  };
}

function handleBootstrap(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  const rawDateKey = String(payload.dateKey || "").trim();
  const targetDateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDateKey)
    ? rawDateKey
    : getBeijingDateKey();

  if (!family) {
    return ok({
      hasFamily: false,
      family: null,
      babies: [],
      currentBaby: null,
      myMember: null,
      dateKey: targetDateKey,
      todayLogs: [],
      todaySummary: summarizeDayLogs([]),
      lastStates: null,
    });
  }

  const babies = db
    .prepare("SELECT * FROM babies WHERE familyId = ? ORDER BY createdAt ASC LIMIT 20")
    .all(family._id)
    .map((b) => ({ ...b, avatarUrl: "" }));

  const currentBaby =
    babies.find((b) => b._id === payload.babyId) ||
    babies.find((b) => b._id === family.currentBabyId) ||
    babies[0] ||
    null;

  const rawMyMember = family.members.find((m) => m.openid === openid) || {
    role: "妈妈",
    nickname: "",
  };
  const myMember = {
    role: rawMyMember.role || "妈妈",
    nickname: rawMyMember.nickname || "",
  };

  let todayLogs = [];
  let lastStates = null;

  if (currentBaby) {
    todayLogs = db
      .prepare(
        "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND dateKey = ? ORDER BY recordTime DESC LIMIT 200"
      )
      .all(family._id, currentBaby._id, targetDateKey)
      .map((row) => ({ ...row }));
    lastStates = fetchLastStates(db, family._id, currentBaby._id);
  }

  return ok({
    hasFamily: true,
    family: sanitizeFamilyForClient(family, openid),
    babies,
    currentBaby,
    myMember,
    dateKey: targetDateKey,
    todayLogs: todayLogs.map((item) => sanitizeDocForClient(item, openid)),
    todaySummary: summarizeDayLogs(todayLogs),
    lastStates,
  });
}

function handleSaveBabyAndFamily(db, openid, payload = {}) {
  const now = Date.now();
  const name = clampText(payload.name, 24);
  const birthDate = String(payload.birthDate || "").trim();
  const gender = payload.gender === "boy" ? "boy" : "girl";
  const role = clampText(payload.role || "妈妈", 12) || "妈妈";
  const nickname = clampText(payload.nickname, 24);
  const birthWeightKg = payload.birthWeightKg ? Number(payload.birthWeightKg) : null;
  const birthHeightCm = payload.birthHeightCm ? Number(payload.birthHeightCm) : null;
  const birthHeadCm = payload.birthHeadCm ? Number(payload.birthHeadCm) : null;

  if (!name) return fail("请填写宝宝昵称或姓名");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return fail("请选择有效的出生日期");
  if (birthWeightKg !== null && (Number.isNaN(birthWeightKg) || birthWeightKg < 0.3 || birthWeightKg > 15)) {
    return fail("请输入合理的出生体重（0.3 ~ 15 kg）");
  }
  if (birthHeightCm !== null && (Number.isNaN(birthHeightCm) || birthHeightCm < 20 || birthHeightCm > 90)) {
    return fail("请输入合理的出生身长（20 ~ 90 cm）");
  }
  if (birthHeadCm !== null && (Number.isNaN(birthHeadCm) || birthHeadCm < 20 || birthHeadCm > 60)) {
    return fail("请输入合理的出生头围（20 ~ 60 cm）");
  }

  let family = getMemberFamily(db, openid, payload.familyId);

  if (!family) {
    const familyId = newId();
    const inviteCode = createUniqueInviteCode(db);
    const memberOpenids = [openid];
    const members = [{ openid, role, nickname, joinedAt: now }];
    db.prepare(
      `INSERT INTO families (_id, inviteCode, creatorOpenid, memberOpenidsJson, membersJson, currentBabyId, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, '', ?, ?)`
    ).run(
      familyId,
      inviteCode,
      openid,
      JSON.stringify(memberOpenids),
      JSON.stringify(members),
      now,
      now
    );
    syncFamilyMemberIndex(db, familyId, memberOpenids);
    family = {
      _id: familyId,
      inviteCode,
      creatorOpenid: openid,
      memberOpenids,
      members,
      currentBabyId: "",
      createdAt: now,
      updatedAt: now,
    };
  } else {
    const members = [...family.members];
    const idx = members.findIndex((m) => m.openid === openid);
    if (idx >= 0) {
      members[idx] = {
        ...members[idx],
        role: role || members[idx].role,
        nickname: nickname !== "" ? nickname : members[idx].nickname || "",
      };
    } else {
      members.push({ openid, role, nickname, joinedAt: now });
    }
    db.prepare("UPDATE families SET membersJson = ?, updatedAt = ? WHERE _id = ?").run(
      JSON.stringify(members),
      now,
      family._id
    );
    family.members = members;
  }

  let babyId = String(payload.babyId || "").trim();
  if (babyId) {
    const babyCheck = db
      .prepare("SELECT _id FROM babies WHERE _id = ? AND familyId = ?")
      .get(babyId, family._id);
    if (!babyCheck) return fail("无权编辑该宝宝档案");
    db.prepare(
      `UPDATE babies
       SET name = ?, gender = ?, birthDate = ?, birthWeightKg = ?, birthHeightCm = ?, birthHeadCm = ?, updatedAt = ?
       WHERE _id = ?`
    ).run(name, gender, birthDate, birthWeightKg, birthHeightCm, birthHeadCm, now, babyId);
  } else {
    babyId = newId();
    db.prepare(
      `INSERT INTO babies (_id, familyId, name, gender, birthDate, birthWeightKg, birthHeightCm, birthHeadCm, avatarFileId, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`
    ).run(
      babyId,
      family._id,
      name,
      gender,
      birthDate,
      birthWeightKg,
      birthHeightCm,
      birthHeadCm,
      now,
      now
    );
    db.prepare("UPDATE families SET currentBabyId = ?, updatedAt = ? WHERE _id = ?").run(
      babyId,
      now,
      family._id
    );

    if (birthWeightKg || birthHeightCm || birthHeadCm) {
      db.prepare(
        `INSERT INTO growth_milestones
         (_id, familyId, babyId, recordKind, recordDate, recordTime, ageText, heightCm, weightKg, headCm, note, authorOpenid, authorRole, createdAt)
         VALUES (?, ?, ?, 'measurement', ?, ?, '出生当天', ?, ?, ?, '出生初始体格档案', ?, ?, ?)`
      ).run(
        newId(),
        family._id,
        babyId,
        birthDate,
        now,
        birthHeightCm,
        birthWeightKg,
        birthHeadCm,
        openid,
        role,
        now
      );
    }
  }

  return handleBootstrap(db, openid, { familyId: family._id, babyId });
}

function handleJoinFamilyByCode(db, openid, payload = {}) {
  const inviteCode = String(payload.inviteCode || "").trim();
  const role = clampText(payload.role || "爸爸", 12) || "爸爸";
  const nickname = clampText(payload.nickname, 24);

  if (!/^\d{6}$/.test(inviteCode)) {
    return fail("请输入 6 位数字同步码");
  }

  const row = db.prepare("SELECT * FROM families WHERE inviteCode = ?").get(inviteCode);
  const family = hydrateFamily(row);
  if (!family) {
    return fail("未找到该同步码对应的档案，请核对后重试");
  }

  const now = Date.now();
  const memberOpenids = [...family.memberOpenids];
  if (!memberOpenids.includes(openid)) {
    if (memberOpenids.length >= MAX_FAMILY_MEMBERS) {
      return fail(`该档案同步设备数已达上限（${MAX_FAMILY_MEMBERS}）`);
    }
    memberOpenids.push(openid);
  }
  const members = [...family.members];
  const idx = members.findIndex((m) => m.openid === openid);
  if (idx >= 0) {
    members[idx] = { ...members[idx], role, nickname: nickname || members[idx].nickname || "" };
  } else {
    members.push({ openid, role, nickname, joinedAt: now });
  }

  // 从用户此前关联的其他档案解绑
  const oldRows = db
    .prepare(
      `SELECT f.* FROM families f
       INNER JOIN family_members_index idx ON f._id = idx.familyId
       WHERE idx.openid = ? AND f._id != ?`
    )
    .all(openid, family._id);

  for (const oldRow of oldRows) {
    const oldFam = hydrateFamily(oldRow);
    const nextOpenids = oldFam.memberOpenids.filter((id) => id !== openid);
    const nextMembers = oldFam.members.filter((m) => m.openid !== openid);
    db.prepare(
      "UPDATE families SET memberOpenidsJson = ?, membersJson = ?, updatedAt = ? WHERE _id = ?"
    ).run(JSON.stringify(nextOpenids), JSON.stringify(nextMembers), now, oldFam._id);
    syncFamilyMemberIndex(db, oldFam._id, nextOpenids);
  }

  db.prepare(
    "UPDATE families SET memberOpenidsJson = ?, membersJson = ?, updatedAt = ? WHERE _id = ?"
  ).run(JSON.stringify(memberOpenids), JSON.stringify(members), now, family._id);
  syncFamilyMemberIndex(db, family._id, memberOpenids);

  return handleBootstrap(db, openid, { familyId: family._id });
}

function handleUpdateMemberRole(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("尚未建立宝宝档案");
  const role = clampText(payload.role, 12);
  const nickname = clampText(payload.nickname, 24);
  if (!role) return fail("请选择记录人标签");

  const now = Date.now();
  const members = [...family.members];
  const idx = members.findIndex((m) => m.openid === openid);
  if (idx >= 0) {
    members[idx] = { ...members[idx], role, nickname };
  } else {
    members.push({ openid, role, nickname, joinedAt: now });
  }
  db.prepare("UPDATE families SET membersJson = ?, updatedAt = ? WHERE _id = ?").run(
    JSON.stringify(members),
    now,
    family._id
  );
  const sanitizedFam = sanitizeFamilyForClient({ ...family, members }, openid);
  const foundMe = members.find((m) => m.openid === openid) || { role };
  return ok({
    members: sanitizedFam.members,
    myMember: { role: foundMe.role, nickname: foundMe.nickname || "" },
  });
}

function handleSwitchBaby(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("尚未建立宝宝档案");
  const baby = resolveVerifiedBaby(db, family, payload.babyId);
  if (!baby) return fail("未找到对应宝宝档案");
  db.prepare("UPDATE families SET currentBabyId = ?, updatedAt = ? WHERE _id = ?").run(
    baby._id,
    Date.now(),
    family._id
  );
  return handleBootstrap(db, openid, { familyId: family._id, babyId: baby._id });
}

function handleRegenInviteCode(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("尚未建立宝宝档案");
  const inviteCode = createUniqueInviteCode(db);
  db.prepare("UPDATE families SET inviteCode = ?, updatedAt = ? WHERE _id = ?").run(
    inviteCode,
    Date.now(),
    family._id
  );
  return ok({ inviteCode });
}

function handleAddCareLog(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("请先创建或同步宝宝档案");
  const baby = resolveVerifiedBaby(db, family, payload.babyId);
  if (!baby) return fail("未找到当前档案的宝宝信息");

  const type = String(payload.type || "");
  if (!["feeding", "sleep", "diaper", "health"].includes(type)) {
    return fail("无效的记录类型");
  }

  const subType = String(payload.subType || "");
  const amountMl = payload.amountMl !== undefined && payload.amountMl !== "" ? Number(payload.amountMl) : 0;
  const durationMin =
    payload.durationMin !== undefined && payload.durationMin !== "" ? Number(payload.durationMin) : 0;
  const foodName = clampText(payload.foodName, 40);
  const note = clampText(payload.note, 200);
  const supplementName = clampText(payload.supplementName || "维生素D3", 24) || "维生素D3";

  if (type === "feeding") {
    if ((subType === "formula" || subType === "bottle_breast") && (!amountMl || amountMl <= 0 || amountMl > 600)) {
      return fail("请输入合理的奶量（1 ~ 600 ml）");
    }
    if (subType === "breast" && (!durationMin || durationMin <= 0 || durationMin > 180)) {
      return fail("请输入合理的亲喂时长（1 ~ 180 分钟）");
    }
    if (subType === "solid" && !foodName) {
      return fail("请选择辅食类别");
    }
  } else if (type === "sleep") {
    if (!durationMin || durationMin <= 0 || durationMin > 960) {
      return fail("请输入合理的睡眠时长（1 ~ 960 分钟）");
    }
  } else if (type === "health" && subType === "temp") {
    const temp = Number(payload.temperatureC);
    if (!temp || temp < 34 || temp > 43) {
      return fail("请输入合理的体温数值（34.0 ~ 43.0 ℃）");
    }
  }

  const rawRecordTime = payload.recordTime ? Number(payload.recordTime) : Date.now();
  const recordTime = Number.isFinite(rawRecordTime) && rawRecordTime > 0 ? rawRecordTime : Date.now();
  const rawDateKey = String(payload.dateKey || "").trim();
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDateKey)
    ? rawDateKey
    : getBeijingDateKey(recordTime);

  const myMember = family.members.find((m) => m.openid === openid) || { role: "家人" };
  const docData = {
    _id: newId(),
    familyId: family._id,
    babyId: baby._id,
    type,
    subType,
    side: clampText(payload.side, 12),
    amountMl: amountMl || 0,
    durationMin: durationMin || 0,
    foodName,
    allergyStatus: clampText(payload.allergyStatus || "good", 16),
    diaperType: clampText(payload.diaperType || "wet", 16),
    poopColor: clampText(payload.poopColor || "yellow", 16),
    supplementName,
    temperatureC: payload.temperatureC ? Number(payload.temperatureC) : null,
    note,
    recordTime,
    dateKey,
    authorOpenid: openid,
    authorRole: myMember.role || "家人",
    createdAt: Date.now(),
  };

  db.prepare(
    `INSERT INTO care_logs
     (_id, familyId, babyId, type, subType, side, amountMl, durationMin, foodName, allergyStatus, diaperType, poopColor, supplementName, temperatureC, note, recordTime, dateKey, authorOpenid, authorRole, createdAt)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    docData._id,
    docData.familyId,
    docData.babyId,
    docData.type,
    docData.subType,
    docData.side,
    docData.amountMl,
    docData.durationMin,
    docData.foodName,
    docData.allergyStatus,
    docData.diaperType,
    docData.poopColor,
    docData.supplementName,
    docData.temperatureC,
    docData.note,
    docData.recordTime,
    docData.dateKey,
    docData.authorOpenid,
    docData.authorRole,
    docData.createdAt
  );

  return ok(sanitizeDocForClient(docData, openid));
}

function handleDeleteCareLog(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("无访问权限");
  const logId = String(payload.logId || "").trim();
  if (!logId) return fail("缺少记录 ID");
  const existing = db
    .prepare("SELECT _id, babyId, type, subType, supplementName, dateKey, createdAt FROM care_logs WHERE _id = ? AND familyId = ?")
    .get(logId, family._id);
  if (!existing) return fail("记录不存在或无权删除");

  db.prepare("DELETE FROM care_logs WHERE _id = ? AND familyId = ?").run(logId, family._id);

  // 双向联动：在首页删除疫苗流水时，同步删除疫苗接种本中的关联记录
  if (existing.type === "health" && existing.subType === "vaccine") {
    let removed = 0;
    if (logId.startsWith("vac_")) {
      const vacId = logId.slice(4);
      removed = db
        .prepare("DELETE FROM growth_milestones WHERE _id = ? AND familyId = ? AND recordKind = 'vaccine'")
        .run(vacId, family._id).changes;
    }
    if (!removed) {
      db.prepare(
        "DELETE FROM growth_milestones WHERE familyId = ? AND babyId = ? AND recordKind = 'vaccine' AND title = ? AND recordDate = ? AND createdAt = ?"
      ).run(
        family._id,
        existing.babyId,
        existing.supplementName || "",
        existing.dateKey || "",
        existing.createdAt
      );
    }
  }
  return ok({ deletedId: logId });
}

function handleListCareLogs(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("请先创建或同步宝宝档案");
  const baby = resolveVerifiedBaby(db, family, payload.babyId);
  if (!baby) return fail("未找到当前档案的宝宝信息");
  const rawDateKey = String(payload.dateKey || "").trim();
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDateKey) ? rawDateKey : getBeijingDateKey();

  const todayLogs = db
    .prepare(
      "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND dateKey = ? ORDER BY recordTime DESC LIMIT 200"
    )
    .all(family._id, baby._id, dateKey)
    .map((r) => ({ ...r }));

  return ok({
    dateKey,
    todayLogs: todayLogs.map((item) => sanitizeDocForClient(item, openid)),
    todaySummary: summarizeDayLogs(todayLogs),
    lastStates: fetchLastStates(db, family._id, baby._id),
  });
}

function handleGetAnalytics(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("请先创建或同步宝宝档案");
  const baby = resolveVerifiedBaby(db, family, payload.babyId);
  if (!baby) return fail("未找到当前档案的宝宝信息");

  const todayKey = getBeijingDateKey();
  const { endTs } = parseDateKeyToRange(todayKey);
  const start7Ts = endTs - 7 * 24 * 3600 * 1000 + 1;

  const logs = db
    .prepare(
      "SELECT * FROM care_logs WHERE familyId = ? AND babyId = ? AND recordTime >= ? ORDER BY recordTime ASC LIMIT 2000"
    )
    .all(family._id, baby._id, start7Ts)
    .map((r) => ({ ...r }));

  const rawMeasurements = db
    .prepare(
      "SELECT * FROM growth_milestones WHERE familyId = ? AND babyId = ? AND recordKind = 'measurement' ORDER BY recordDate ASC, createdAt ASC LIMIT 200"
    )
    .all(family._id, baby._id)
    .map(hydrateGrowth);

  const vaccines = db
    .prepare(
      "SELECT * FROM growth_milestones WHERE familyId = ? AND babyId = ? AND recordKind = 'vaccine' ORDER BY recordDate DESC, createdAt DESC LIMIT 100"
    )
    .all(family._id, baby._id)
    .map((r) => sanitizeDocForClient(hydrateGrowth(r), openid));

  const dayMap = {};
  const dayKeys = [];
  for (let i = 6; i >= 0; i -= 1) {
    const ts = Date.now() - i * 86400000;
    const k = getBeijingDateKey(ts);
    dayKeys.push(k);
    dayMap[k] = {
      dateKey: k,
      shortLabel: k.slice(5),
      milkMl: 0,
      breastMin: 0,
      sleepMin: 0,
      diaperCount: 0,
    };
  }

  const roleMap = {};
  for (const item of logs) {
    const dk = item.dateKey || getBeijingDateKey(item.recordTime);
    if (dayMap[dk]) {
      if (item.type === "feeding") {
        if (item.subType === "formula" || item.subType === "bottle_breast") {
          dayMap[dk].milkMl += Number(item.amountMl || 0);
        } else if (item.subType === "breast") {
          dayMap[dk].breastMin += Number(item.durationMin || 0);
        }
      } else if (item.type === "sleep") {
        dayMap[dk].sleepMin += Number(item.durationMin || 0);
      } else if (item.type === "diaper") {
        dayMap[dk].diaperCount += 1;
      }
    }

    const r = item.authorRole || "家人";
    if (!roleMap[r]) {
      roleMap[r] = { role: r, total: 0, feeding: 0, sleep: 0, diaper: 0, health: 0 };
    }
    roleMap[r].total += 1;
    if (roleMap[r][item.type] !== undefined) {
      roleMap[r][item.type] += 1;
    }
  }

  const totalLogs7d = logs.length || 1;
  const partnerStats = Object.values(roleMap)
    .sort((a, b) => b.total - a.total)
    .map((entry) => ({
      ...entry,
      percent: Math.round((entry.total / totalLogs7d) * 100),
    }));

  const measurements = rawMeasurements.map((m, idx) => {
    const prev = idx > 0 ? rawMeasurements[idx - 1] : null;
    return sanitizeDocForClient(
      {
        ...m,
        weightDelta:
          prev && m.weightKg && prev.weightKg
            ? Number((Number(m.weightKg) - Number(prev.weightKg)).toFixed(2))
            : null,
        heightDelta:
          prev && m.heightCm && prev.heightCm
            ? Number((Number(m.heightCm) - Number(prev.heightCm)).toFixed(1))
            : null,
      },
      openid
    );
  });

  return ok({
    dailySeries: dayKeys.map((k) => dayMap[k]),
    partnerStats,
    totalLogs7d: logs.length,
    measurements,
    vaccines,
  });
}

function handleAddGrowthMilestone(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("请先创建或同步宝宝档案");
  const baby = resolveVerifiedBaby(db, family, payload.babyId);
  if (!baby) return fail("未找到当前档案的宝宝信息");

  const recordKind = payload.recordKind === "vaccine" ? "vaccine" : "measurement";
  const rawRecordDate = String(payload.recordDate || "").trim();
  const recordDate = /^\d{4}-\d{2}-\d{2}$/.test(rawRecordDate)
    ? rawRecordDate
    : getBeijingDateKey();
  const myMember = family.members.find((m) => m.openid === openid) || { role: "妈妈" };

  if (recordKind === "vaccine") {
    const vaccineName = clampText(payload.title || payload.vaccineName, 32);
    const doseLabel = clampText(payload.milestoneTag || payload.doseLabel || "第1剂", 16) || "第1剂";
    const reaction = clampText(payload.content || payload.reaction || "状态良好", 24) || "状态良好";
    if (!vaccineName) {
      return fail("请选择接种的疫苗名称");
    }

    const now = Date.now();
    const doc = {
      _id: newId(),
      familyId: family._id,
      babyId: baby._id,
      recordKind: "vaccine",
      recordDate,
      recordTime: now,
      ageText: computeAgeLabel(baby.birthDate, recordDate),
      milestoneTag: doseLabel,
      title: vaccineName,
      content: reaction,
      photoFileIds: [],
      note: "",
      authorOpenid: openid,
      authorRole: myMember.role || "家人",
      createdAt: now,
    };

    db.prepare(
      `INSERT INTO growth_milestones
       (_id, familyId, babyId, recordKind, recordDate, recordTime, ageText, milestoneTag, title, content, photoFileIdsJson, note, authorOpenid, authorRole, createdAt)
       VALUES (?, ?, ?, 'vaccine', ?, ?, ?, ?, ?, ?, '[]', '', ?, ?, ?)`
    ).run(
      doc._id,
      doc.familyId,
      doc.babyId,
      doc.recordDate,
      doc.recordTime,
      doc.ageText,
      doc.milestoneTag,
      doc.title,
      doc.content,
      doc.authorOpenid,
      doc.authorRole,
      doc.createdAt
    );

    if (payload.syncToCareLog !== false) {
      const { startTs } = parseDateKeyToRange(recordDate);
      const logTime = recordDate === getBeijingDateKey(now) ? now : startTs + 10 * 3600 * 1000;
      db.prepare(
        `INSERT INTO care_logs
         (_id, familyId, babyId, type, subType, side, amountMl, durationMin, foodName, allergyStatus, diaperType, poopColor, supplementName, temperatureC, note, recordTime, dateKey, authorOpenid, authorRole, createdAt)
         VALUES (?, ?, ?, 'health', 'vaccine', '', 0, 0, ?, 'good', 'wet', 'yellow', ?, NULL, ?, ?, ?, ?, ?, ?)`
      ).run(
        `vac_${doc._id}`,
        family._id,
        baby._id,
        doseLabel,
        vaccineName,
        `${doseLabel} · ${reaction}`,
        logTime,
        recordDate,
        openid,
        myMember.role || "家人",
        now
      );
    }

    return ok(sanitizeDocForClient(doc, openid));
  }

  const heightCm = payload.heightCm !== undefined && payload.heightCm !== "" ? Number(payload.heightCm) : null;
  const weightKg = payload.weightKg !== undefined && payload.weightKg !== "" ? Number(payload.weightKg) : null;
  const headCm = payload.headCm !== undefined && payload.headCm !== "" ? Number(payload.headCm) : null;
  if (heightCm === null && weightKg === null && headCm === null) {
    return fail("身高、体重、头围请至少填写一项");
  }
  if (weightKg !== null && (Number.isNaN(weightKg) || weightKg < 0.3 || weightKg > 50)) {
    return fail("请输入合理的体重数值（0.3 ~ 50 kg）");
  }
  if (heightCm !== null && (Number.isNaN(heightCm) || heightCm < 20 || heightCm > 180)) {
    return fail("请输入合理的身高数值（20 ~ 180 cm）");
  }
  if (headCm !== null && (Number.isNaN(headCm) || headCm < 20 || headCm > 70)) {
    return fail("请输入合理的头围数值（20 ~ 70 cm）");
  }

  const now = Date.now();
  const doc = {
    _id: newId(),
    familyId: family._id,
    babyId: baby._id,
    recordKind: "measurement",
    recordDate,
    recordTime: now,
    ageText: computeAgeLabel(baby.birthDate, recordDate),
    heightCm,
    weightKg,
    headCm,
    note: clampText(payload.note, 200),
    authorOpenid: openid,
    authorRole: myMember.role || "家人",
    createdAt: now,
  };

  db.prepare(
    `INSERT INTO growth_milestones
     (_id, familyId, babyId, recordKind, recordDate, recordTime, ageText, heightCm, weightKg, headCm, note, authorOpenid, authorRole, createdAt)
     VALUES (?, ?, ?, 'measurement', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    doc._id,
    doc.familyId,
    doc.babyId,
    doc.recordDate,
    doc.recordTime,
    doc.ageText,
    doc.heightCm,
    doc.weightKg,
    doc.headCm,
    doc.note,
    doc.authorOpenid,
    doc.authorRole,
    doc.createdAt
  );

  return ok(sanitizeDocForClient(doc, openid));
}

function handleListGrowthMilestones(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("请先创建或同步宝宝档案");
  const baby = resolveVerifiedBaby(db, family, payload.babyId);
  if (!baby) return fail("未找到当前档案的宝宝信息");

  const kind = String(payload.recordKind || "measurement");
  const rows = db
    .prepare(
      "SELECT * FROM growth_milestones WHERE familyId = ? AND babyId = ? AND recordKind = ? ORDER BY recordDate DESC, createdAt DESC LIMIT 200"
    )
    .all(family._id, baby._id, kind)
    .map((r) => sanitizeDocForClient(hydrateGrowth(r), openid));

  return ok({ items: rows });
}

function handleDeleteGrowthMilestone(db, openid, payload = {}) {
  const family = getMemberFamily(db, openid, payload.familyId);
  if (!family) return fail("无访问权限");
  const id = String(payload.id || "").trim();
  if (!id) return fail("缺少记录 ID");
  const existing = db
    .prepare("SELECT _id, babyId, recordKind, title, recordDate, createdAt FROM growth_milestones WHERE _id = ? AND familyId = ?")
    .get(id, family._id);
  if (!existing) return fail("记录不存在或无权删除");

  db.prepare("DELETE FROM growth_milestones WHERE _id = ? AND familyId = ?").run(id, family._id);

  // 删除疫苗记录时，同步清理首页照护流水中关联的那条接种记录
  if (existing.recordKind === "vaccine") {
    const byLinkedId = db
      .prepare("DELETE FROM care_logs WHERE _id = ? AND familyId = ?")
      .run(`vac_${id}`, family._id);
    if (!byLinkedId.changes) {
      db.prepare(
        "DELETE FROM care_logs WHERE familyId = ? AND babyId = ? AND type = 'health' AND subType = 'vaccine' AND supplementName = ? AND dateKey = ? AND createdAt = ?"
      ).run(
        family._id,
        existing.babyId,
        existing.title || "",
        existing.recordDate || "",
        existing.createdAt
      );
    }
  }
  return ok({ deletedId: id });
}

function dispatchAction(db, openid, action, payload = {}) {
  switch (action) {
    case "bootstrap":
      return handleBootstrap(db, openid, payload);
    case "saveBabyAndFamily":
      return handleSaveBabyAndFamily(db, openid, payload);
    case "joinFamilyByCode":
      return handleJoinFamilyByCode(db, openid, payload);
    case "updateMemberRole":
      return handleUpdateMemberRole(db, openid, payload);
    case "switchBaby":
      return handleSwitchBaby(db, openid, payload);
    case "regenInviteCode":
      return handleRegenInviteCode(db, openid, payload);
    case "addCareLog":
      return handleAddCareLog(db, openid, payload);
    case "deleteCareLog":
      return handleDeleteCareLog(db, openid, payload);
    case "listCareLogs":
      return handleListCareLogs(db, openid, payload);
    case "getAnalytics":
      return handleGetAnalytics(db, openid, payload);
    case "addGrowthMilestone":
      return handleAddGrowthMilestone(db, openid, payload);
    case "listGrowthMilestones":
      return handleListGrowthMilestones(db, openid, payload);
    case "deleteGrowthMilestone":
      return handleDeleteGrowthMilestone(db, openid, payload);
    default:
      return fail(`未知操作类型: ${String(action || "")}`, 400);
  }
}

module.exports = {
  dispatchAction,
};
