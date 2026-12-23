const crypto = require("crypto");
const cloud = require("wx-server-sdk");

cloud.init({
  env: cloud.DYNAMIC_CURRENT_ENV,
});

const db = cloud.database();
const _ = db.command;

const MAX_FAMILY_MEMBERS = 12;

function ok(data, message = "ok") {
  return { code: 0, message, data };
}

function fail(message, code = -1) {
  return { code, message: String(message || "操作失败"), data: null };
}

function clampText(val, maxLen = 120) {
  return String(val || "").trim().slice(0, maxLen);
}

function isSafeCloudFileId(fid) {
  return typeof fid === "string" && /^cloud:\/\/[a-zA-Z0-9._-]+\//.test(fid);
}

async function checkTextSafe(openid, text, scene = 2) {
  const content = String(text || "").trim();
  if (!content) return { safe: true };
  try {
    const res = await cloud.openapi.security.msgSecCheck({
      openid,
      scene,
      version: 2,
      content: content.slice(0, 1500),
    });
    const suggest = res && res.result && res.result.suggest;
    if (suggest === "risky") {
      return { safe: false, message: "输入内容包含敏感词，请修改后重试" };
    }
    return { safe: true };
  } catch (err) {
    // 明确命中 87014 违规码才拦截；接口权限未开通或网络波动时放行，避免影响正常记账
    if (err && (err.errCode === 87014 || err.code === 87014)) {
      return { safe: false, message: "输入内容包含敏感词，请修改后重试" };
    }
    return { safe: true };
  }
}

async function resolveVerifiedBaby(family, requestedBabyId) {
  const targetId = String(requestedBabyId || family.currentBabyId || "").trim();
  if (!targetId) return null;
  const docRes = await db.collection("babies").doc(targetId).get().catch(() => null);
  const baby = docRes && docRes.data;
  if (!baby || baby.familyId !== family._id) return null;
  return baby;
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
    const todayKey = getBeijingDateKey();
    return parseDateKeyToRange(todayKey);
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
  if (totalMonths === 0) {
    return `出生第${totalDays}天`;
  }
  if (totalMonths < 24) {
    return days > 0
      ? `${totalMonths}个月${days}天 · 第${totalDays}天`
      : `${totalMonths}个月整 · 第${totalDays}天`;
  }
  const remMonths = months;
  return `${years}岁${remMonths > 0 ? remMonths + "个月" : ""}${days > 0 ? days + "天" : ""}`;
}

function resolveCallerOpenid() {
  const wxContext = cloud.getWXContext();
  return (wxContext && wxContext.OPENID) || "";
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

async function resolveTempUrlsMap(fileIds) {
  const unique = Array.from(
    new Set(
      (fileIds || []).filter((fid) => typeof fid === "string" && fid.startsWith("cloud://"))
    )
  );
  const urlMap = {};
  if (unique.length === 0) return urlMap;

  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    try {
      const res = await cloud.getTempFileURL({ fileList: chunk });
      for (const entry of (res && res.fileList) || []) {
        if (entry && entry.fileID && entry.tempFileURL) {
          urlMap[entry.fileID] = entry.tempFileURL;
        }
      }
    } catch (e) {
      // fallback to raw fileID if temp URL signing fails transiently
    }
  }
  return urlMap;
}

async function getMemberFamily(openid, expectedFamilyId) {
  if (expectedFamilyId) {
    const docRes = await db.collection("families").doc(expectedFamilyId).get().catch(() => null);
    const fam = docRes && docRes.data;
    if (!fam || !Array.isArray(fam.memberOpenids) || !fam.memberOpenids.includes(openid)) {
      return null;
    }
    return fam;
  }
  const listRes = await db
    .collection("families")
    .where({ memberOpenids: openid })
    .limit(1)
    .get();
  return (listRes.data && listRes.data[0]) || null;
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

async function fetchLastStates(familyId, babyId) {
  const [feedRes, sleepRes, diaperRes, bottleRes, breastRes] = await Promise.all([
    db
      .collection("care_logs")
      .where({ familyId, babyId, type: "feeding" })
      .orderBy("recordTime", "desc")
      .limit(1)
      .get(),
    db
      .collection("care_logs")
      .where({ familyId, babyId, type: "sleep" })
      .orderBy("recordTime", "desc")
      .limit(1)
      .get(),
    db
      .collection("care_logs")
      .where({ familyId, babyId, type: "diaper" })
      .orderBy("recordTime", "desc")
      .limit(1)
      .get(),
    db
      .collection("care_logs")
      .where({
        familyId,
        babyId,
        type: "feeding",
        subType: _.in(["formula", "bottle_breast"]),
      })
      .orderBy("recordTime", "desc")
      .limit(1)
      .get(),
    db
      .collection("care_logs")
      .where({ familyId, babyId, type: "feeding", subType: "breast" })
      .orderBy("recordTime", "desc")
      .limit(1)
      .get(),
  ]);

  const lastFeeding = (feedRes.data && feedRes.data[0]) || null;
  const lastSleep = (sleepRes.data && sleepRes.data[0]) || null;
  const lastDiaper = (diaperRes.data && diaperRes.data[0]) || null;
  const lastBottle = (bottleRes.data && bottleRes.data[0]) || null;
  const lastBreast = (breastRes.data && breastRes.data[0]) || null;

  return {
    lastFeeding: sanitizeDocForClient(lastFeeding, ""),
    lastSleep: sanitizeDocForClient(lastSleep, ""),
    lastDiaper: sanitizeDocForClient(lastDiaper, ""),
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

async function handleBootstrap(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) {
    return ok({
      hasFamily: false,
      family: null,
      babies: [],
      currentBaby: null,
      myMember: null,
      dateKey: payload.dateKey || getBeijingDateKey(),
      todayLogs: [],
      todaySummary: summarizeDayLogs([]),
      lastStates: null,
    });
  }

  const babiesRes = await db
    .collection("babies")
    .where({ familyId: family._id })
    .orderBy("createdAt", "asc")
    .limit(20)
    .get();
  const rawBabies = babiesRes.data || [];
  const avatarMap = await resolveTempUrlsMap(rawBabies.map((b) => b.avatarFileId));
  const babies = rawBabies.map((b) => ({
    ...b,
    avatarUrl: (b.avatarFileId && avatarMap[b.avatarFileId]) || b.avatarFileId || "",
  }));

  let currentBaby =
    babies.find((b) => b._id === payload.babyId) ||
    babies.find((b) => b._id === family.currentBabyId) ||
    babies[0] ||
    null;

  const rawMyMember =
    (Array.isArray(family.members) && family.members.find((m) => m.openid === openid)) || {
      role: "妈妈",
      nickname: "",
    };
  const myMember = {
    role: rawMyMember.role || "妈妈",
    nickname: rawMyMember.nickname || "",
  };

  const rawDateKey = String(payload.dateKey || "").trim();
  const targetDateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDateKey)
    ? rawDateKey
    : getBeijingDateKey();
  let todayLogs = [];
  let lastStates = null;

  if (currentBaby) {
    const logsRes = await db
      .collection("care_logs")
      .where({
        familyId: family._id,
        babyId: currentBaby._id,
        dateKey: targetDateKey,
      })
      .orderBy("recordTime", "desc")
      .limit(100)
      .get();
    todayLogs = logsRes.data || [];
    lastStates = await fetchLastStates(family._id, currentBaby._id);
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

async function createUniqueInviteCode() {
  for (let i = 0; i < 5; i += 1) {
    const code = generateInviteCode();
    const exist = await db.collection("families").where({ inviteCode: code }).count();
    if (!exist.total) return code;
  }
  return generateInviteCode();
}

async function handleSaveBabyAndFamily(openid, payload = {}) {
  const now = Date.now();
  const name = clampText(payload.name, 24);
  const birthDate = String(payload.birthDate || "").trim();
  const gender = payload.gender === "boy" ? "boy" : "girl";
  const role = clampText(payload.role || "妈妈", 12) || "妈妈";
  const nickname = clampText(payload.nickname, 24);
  const birthWeightKg = payload.birthWeightKg ? Number(payload.birthWeightKg) : null;
  const birthHeightCm = payload.birthHeightCm ? Number(payload.birthHeightCm) : null;
  const birthHeadCm = payload.birthHeadCm ? Number(payload.birthHeadCm) : null;
  const rawAvatar = typeof payload.avatarFileId === "string" ? payload.avatarFileId.trim() : "";
  const avatarFileId = rawAvatar && isSafeCloudFileId(rawAvatar) ? rawAvatar : "";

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

  const sec = await checkTextSafe(openid, `${name} ${nickname}`, 1);
  if (!sec.safe) return fail(sec.message);

  let family = await getMemberFamily(openid, payload.familyId);

  if (!family) {
    const inviteCode = await createUniqueInviteCode();
    const famDoc = {
      inviteCode,
      creatorOpenid: openid,
      memberOpenids: [openid],
      members: [
        {
          openid,
          role,
          nickname,
          joinedAt: now,
        },
      ],
      currentBabyId: "",
      createdAt: now,
      updatedAt: now,
    };
    const addFam = await db.collection("families").add({ data: famDoc });
    family = { _id: addFam._id, ...famDoc };
  } else {
    const members = Array.isArray(family.members) ? [...family.members] : [];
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
    await db.collection("families").doc(family._id).update({
      data: {
        members,
        updatedAt: now,
      },
    });
    family.members = members;
  }

  let babyId = payload.babyId || "";
  if (babyId) {
    const babyCheck = await db.collection("babies").doc(babyId).get().catch(() => null);
    if (!babyCheck || !babyCheck.data || babyCheck.data.familyId !== family._id) {
      return fail("无权编辑该宝宝档案");
    }
    const updateData = {
      name,
      gender,
      birthDate,
      birthWeightKg,
      birthHeightCm,
      birthHeadCm,
      updatedAt: now,
    };
    if (avatarFileId) updateData.avatarFileId = avatarFileId;
    await db.collection("babies").doc(babyId).update({ data: updateData });
  } else {
    const babyDoc = {
      familyId: family._id,
      name,
      gender,
      birthDate,
      birthWeightKg,
      birthHeightCm,
      birthHeadCm,
      avatarFileId,
      createdAt: now,
      updatedAt: now,
    };
    const addBaby = await db.collection("babies").add({ data: babyDoc });
    babyId = addBaby._id;
    await db.collection("families").doc(family._id).update({
      data: {
        currentBabyId: babyId,
        updatedAt: now,
      },
    });

    if (birthWeightKg || birthHeightCm || birthHeadCm) {
      await db.collection("growth_milestones").add({
        data: {
          familyId: family._id,
          babyId,
          recordKind: "measurement",
          recordDate: birthDate,
          recordTime: now,
          ageText: "出生当天",
          heightCm: birthHeightCm,
          weightKg: birthWeightKg,
          headCm: birthHeadCm,
          note: "出生初始体格档案",
          authorOpenid: openid,
          authorRole: role,
          createdAt: now,
        },
      });
    }

    await db.collection("growth_milestones").add({
      data: {
        familyId: family._id,
        babyId,
        recordKind: "milestone",
        recordDate: birthDate,
        recordTime: now,
        ageText: "出生第1天",
        milestoneTag: "初见世界",
        title: `${name}来到爸爸妈妈身边啦`,
        content: `欢迎你来到这个温暖的家${birthWeightKg ? "，出生体重 " + birthWeightKg + " kg" : ""}${birthHeightCm ? "，身长 " + birthHeightCm + " cm" : ""}。`,
        photoFileIds: [],
        authorOpenid: openid,
        authorRole: role,
        createdAt: now,
      },
    });
  }

  return handleBootstrap(openid, { familyId: family._id, babyId });
}

async function handleJoinFamilyByCode(openid, payload = {}) {
  const inviteCode = String(payload.inviteCode || "").trim();
  const role = clampText(payload.role || "爸爸", 12) || "爸爸";
  const nickname = clampText(payload.nickname, 24);

  if (!/^\d{6}$/.test(inviteCode)) {
    return fail("请输入 6 位数字家庭邀请码");
  }

  const famRes = await db.collection("families").where({ inviteCode }).limit(1).get();
  const family = famRes.data && famRes.data[0];
  if (!family) {
    return fail("未找到该邀请码对应的家庭，请核对后重试");
  }

  const now = Date.now();
  const memberOpenids = Array.isArray(family.memberOpenids) ? [...family.memberOpenids] : [];
  if (!memberOpenids.includes(openid)) {
    if (memberOpenids.length >= MAX_FAMILY_MEMBERS) {
      return fail(`该家庭成员已达上限（${MAX_FAMILY_MEMBERS}人）`);
    }
    memberOpenids.push(openid);
  }
  const members = Array.isArray(family.members) ? [...family.members] : [];
  const idx = members.findIndex((m) => m.openid === openid);
  if (idx >= 0) {
    members[idx] = { ...members[idx], role, nickname: nickname || members[idx].nickname || "" };
  } else {
    members.push({ openid, role, nickname, joinedAt: now });
  }

  // 从用户此前加入的其他家庭中移除，确保下次冷启动 bootstrap 准确落在当前新加入的家庭
  const oldFamsRes = await db
    .collection("families")
    .where({ memberOpenids: openid })
    .limit(20)
    .get();
  const oldFamilies = (oldFamsRes.data || []).filter((f) => f._id !== family._id);
  for (const oldFam of oldFamilies) {
    const nextOpenids = (oldFam.memberOpenids || []).filter((id) => id !== openid);
    const nextMembers = (oldFam.members || []).filter((m) => m.openid !== openid);
    await db
      .collection("families")
      .doc(oldFam._id)
      .update({
        data: {
          memberOpenids: nextOpenids,
          members: nextMembers,
          updatedAt: now,
        },
      })
      .catch(() => {});
  }

  await db.collection("families").doc(family._id).update({
    data: {
      memberOpenids,
      members,
      updatedAt: now,
    },
  });

  return handleBootstrap(openid, { familyId: family._id });
}

async function handleUpdateMemberRole(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("尚未加入家庭");
  const role = clampText(payload.role, 12);
  const nickname = clampText(payload.nickname, 24);
  if (!role) return fail("请选择家庭角色称呼");

  const members = Array.isArray(family.members) ? [...family.members] : [];
  const idx = members.findIndex((m) => m.openid === openid);
  if (idx >= 0) {
    members[idx] = { ...members[idx], role, nickname };
  } else {
    members.push({ openid, role, nickname, joinedAt: Date.now() });
  }
  await db.collection("families").doc(family._id).update({
    data: { members, updatedAt: Date.now() },
  });
  const sanitizedFam = sanitizeFamilyForClient({ ...family, members }, openid);
  const foundMe = members.find((m) => m.openid === openid) || { role };
  return ok({
    members: sanitizedFam.members,
    myMember: { role: foundMe.role, nickname: foundMe.nickname || "" },
  });
}

async function handleSwitchBaby(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("尚未加入家庭");
  const babyId = String(payload.babyId || "");
  const babyCheck = await db.collection("babies").doc(babyId).get().catch(() => null);
  if (!babyCheck || !babyCheck.data || babyCheck.data.familyId !== family._id) {
    return fail("未找到对应宝宝档案");
  }
  await db.collection("families").doc(family._id).update({
    data: { currentBabyId: babyId, updatedAt: Date.now() },
  });
  return handleBootstrap(openid, { familyId: family._id, babyId });
}

async function handleRegenInviteCode(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("尚未加入家庭");
  const inviteCode = await createUniqueInviteCode();
  await db.collection("families").doc(family._id).update({
    data: { inviteCode, updatedAt: Date.now() },
  });
  return ok({ inviteCode });
}

async function handleAddCareLog(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("请先创建或加入宝宝家庭");

  const baby = await resolveVerifiedBaby(family, payload.babyId);
  if (!baby) return fail("未找到当前家庭的宝宝档案");
  const babyId = baby._id;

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
      return fail("请填写辅食食材名称");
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

  if (foodName || note) {
    const sec = await checkTextSafe(openid, `${foodName} ${note}`, 2);
    if (!sec.safe) return fail(sec.message);
  }

  const rawRecordTime = payload.recordTime ? Number(payload.recordTime) : Date.now();
  const recordTime = Number.isFinite(rawRecordTime) && rawRecordTime > 0 ? rawRecordTime : Date.now();
  const rawDateKey = String(payload.dateKey || "").trim();
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDateKey)
    ? rawDateKey
    : getBeijingDateKey(recordTime);
  const myMember = (Array.isArray(family.members) && family.members.find((m) => m.openid === openid)) || {
    role: "家人",
  };

  const docData = {
    familyId: family._id,
    babyId,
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

  const addRes = await db.collection("care_logs").add({ data: docData });
  return ok(sanitizeDocForClient({ _id: addRes._id, ...docData }, openid));
}

async function handleDeleteCareLog(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("无访问权限");
  const logId = String(payload.logId || "");
  if (!logId) return fail("缺少记录 ID");

  const docRes = await db.collection("care_logs").doc(logId).get().catch(() => null);
  if (!docRes || !docRes.data || docRes.data.familyId !== family._id) {
    return fail("记录不存在或无权删除");
  }
  await db.collection("care_logs").doc(logId).remove();
  return ok({ deletedId: logId });
}

async function handleListCareLogs(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("请先创建或加入家庭");
  const baby = await resolveVerifiedBaby(family, payload.babyId);
  if (!baby) return fail("未找到当前家庭的宝宝档案");
  const babyId = baby._id;
  const rawDateKey = String(payload.dateKey || "").trim();
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(rawDateKey)
    ? rawDateKey
    : getBeijingDateKey();

  const logsRes = await db
    .collection("care_logs")
    .where({
      familyId: family._id,
      babyId,
      dateKey,
    })
    .orderBy("recordTime", "desc")
    .limit(100)
    .get();

  const todayLogs = logsRes.data || [];
  const lastStates = await fetchLastStates(family._id, babyId);

  return ok({
    dateKey,
    todayLogs: todayLogs.map((item) => sanitizeDocForClient(item, openid)),
    todaySummary: summarizeDayLogs(todayLogs),
    lastStates,
  });
}

async function handleGetAnalytics(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("请先创建或加入家庭");
  const baby = await resolveVerifiedBaby(family, payload.babyId);
  if (!baby) return fail("未找到当前家庭的宝宝档案");
  const babyId = baby._id;

  const todayKey = getBeijingDateKey();
  const { endTs } = parseDateKeyToRange(todayKey);
  const start7Ts = endTs - 7 * 24 * 3600 * 1000 + 1;

  const [logsRes, measureRes] = await Promise.all([
    db
      .collection("care_logs")
      .where({
        familyId: family._id,
        babyId,
        recordTime: _.gte(start7Ts),
      })
      .orderBy("recordTime", "asc")
      .limit(1000)
      .get(),
    db
      .collection("growth_milestones")
      .where({
        familyId: family._id,
        babyId,
        recordKind: "measurement",
      })
      .orderBy("recordDate", "asc")
      .limit(100)
      .get(),
  ]);

  const logs = logsRes.data || [];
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

  const rawMeasurements = measureRes.data || [];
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
  });
}

async function handleAddGrowthMilestone(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("请先创建或加入家庭");
  const baby = await resolveVerifiedBaby(family, payload.babyId);
  if (!baby) return fail("未找到当前家庭的宝宝档案");
  const babyId = baby._id;

  const recordKind = payload.recordKind === "measurement" ? "measurement" : "milestone";
  const rawRecordDate = String(payload.recordDate || "").trim();
  const recordDate = /^\d{4}-\d{2}-\d{2}$/.test(rawRecordDate)
    ? rawRecordDate
    : getBeijingDateKey();
  const myMember = (Array.isArray(family.members) && family.members.find((m) => m.openid === openid)) || {
    role: "妈妈",
  };

  if (recordKind === "measurement") {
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
    const note = clampText(payload.note, 200);
    if (note) {
      const sec = await checkTextSafe(openid, note, 2);
      if (!sec.safe) return fail(sec.message);
    }
    const doc = {
      familyId: family._id,
      babyId,
      recordKind: "measurement",
      recordDate,
      recordTime: Date.now(),
      ageText: computeAgeLabel(baby.birthDate, recordDate),
      heightCm,
      weightKg,
      headCm,
      note,
      authorOpenid: openid,
      authorRole: myMember.role || "家人",
      createdAt: Date.now(),
    };
    const res = await db.collection("growth_milestones").add({ data: doc });
    return ok(sanitizeDocForClient({ _id: res._id, ...doc }, openid));
  }

  const title = clampText(payload.title, 60);
  const milestoneTag = clampText(payload.milestoneTag || "成长瞬间", 20) || "成长瞬间";
  const content = clampText(payload.content, 500);
  const photoFileIds = Array.isArray(payload.photoFileIds)
    ? payload.photoFileIds.filter(isSafeCloudFileId).slice(0, 6)
    : [];

  if (!title && !content && photoFileIds.length === 0) {
    return fail("请填写里程碑标题、寄语或上传一张照片");
  }

  const sec = await checkTextSafe(openid, `${title} ${content}`, 3);
  if (!sec.safe) return fail(sec.message);

  const doc = {
    familyId: family._id,
    babyId,
    recordKind: "milestone",
    recordDate,
    recordTime: Date.now(),
    ageText: computeAgeLabel(baby.birthDate, recordDate),
    milestoneTag,
    title: title || milestoneTag,
    content,
    photoFileIds,
    authorOpenid: openid,
    authorRole: myMember.role || "家人",
    createdAt: Date.now(),
  };
  const res = await db.collection("growth_milestones").add({ data: doc });
  const urlMap = await resolveTempUrlsMap(photoFileIds);
  const photoUrls = photoFileIds.map((fid) => urlMap[fid] || fid);
  return ok(sanitizeDocForClient({ _id: res._id, ...doc, photoUrls }, openid));
}

async function handleListGrowthMilestones(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("请先创建或加入家庭");
  const baby = await resolveVerifiedBaby(family, payload.babyId);
  if (!baby) return fail("未找到当前家庭的宝宝档案");
  const babyId = baby._id;
  const whereCond = { familyId: family._id, babyId };
  if (payload.recordKind) {
    whereCond.recordKind = payload.recordKind;
  }

  const listRes = await db
    .collection("growth_milestones")
    .where(whereCond)
    .orderBy("recordDate", "desc")
    .orderBy("createdAt", "desc")
    .limit(100)
    .get();

  const rawItems = listRes.data || [];
  const allFileIds = [];
  for (const it of rawItems) {
    if (Array.isArray(it.photoFileIds)) {
      allFileIds.push(...it.photoFileIds);
    }
  }
  const urlMap = await resolveTempUrlsMap(allFileIds);

  return ok({
    items: rawItems.map((item) => {
      const sanitized = sanitizeDocForClient(item, openid);
      if (Array.isArray(sanitized.photoFileIds)) {
        sanitized.photoUrls = sanitized.photoFileIds.map((fid) => urlMap[fid] || fid);
      }
      return sanitized;
    }),
  });
}

async function handleDeleteGrowthMilestone(openid, payload = {}) {
  const family = await getMemberFamily(openid, payload.familyId);
  if (!family) return fail("无访问权限");
  const id = String(payload.id || "");
  if (!id) return fail("缺少记录 ID");
  const docRes = await db.collection("growth_milestones").doc(id).get().catch(() => null);
  if (!docRes || !docRes.data || docRes.data.familyId !== family._id) {
    return fail("记录不存在或无权删除");
  }
  const photoFileIds = Array.isArray(docRes.data.photoFileIds)
    ? docRes.data.photoFileIds.filter(isSafeCloudFileId)
    : [];
  await db.collection("growth_milestones").doc(id).remove();
  if (photoFileIds.length > 0) {
    await cloud.deleteFile({ fileList: photoFileIds }).catch(() => {});
  }
  return ok({ deletedId: id });
}

exports.main = async (event) => {
  try {
    const openid = resolveCallerOpenid(event);
    if (!openid) {
      return fail("无法获取小程序用户身份，请在微信小程序中打开", 401);
    }

    const action = event && event.action;
    const payload = (event && event.payload) || {};

    switch (action) {
      case "bootstrap":
        return await handleBootstrap(openid, payload);
      case "saveBabyAndFamily":
        return await handleSaveBabyAndFamily(openid, payload);
      case "joinFamilyByCode":
        return await handleJoinFamilyByCode(openid, payload);
      case "updateMemberRole":
        return await handleUpdateMemberRole(openid, payload);
      case "switchBaby":
        return await handleSwitchBaby(openid, payload);
      case "regenInviteCode":
        return await handleRegenInviteCode(openid, payload);
      case "addCareLog":
        return await handleAddCareLog(openid, payload);
      case "deleteCareLog":
        return await handleDeleteCareLog(openid, payload);
      case "listCareLogs":
        return await handleListCareLogs(openid, payload);
      case "getAnalytics":
        return await handleGetAnalytics(openid, payload);
      case "addGrowthMilestone":
        return await handleAddGrowthMilestone(openid, payload);
      case "listGrowthMilestones":
        return await handleListGrowthMilestones(openid, payload);
      case "deleteGrowthMilestone":
        return await handleDeleteGrowthMilestone(openid, payload);
      default:
        return fail(`未知操作类型: ${String(action || "")}`, 400);
    }
  } catch (err) {
    return fail(err && err.message ? err.message : "服务内部错误", 500);
  }
};
