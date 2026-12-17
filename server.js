const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

const INITIAL_KINGDOMS_TEMPLATE = [
  {
    id: 0,
    name: "مملكة الشمال",
    gold: 160,
    food: 130,
    industry: 110,
    happiness: 75,
    army: 20,
    farms: 1,
    workshops: 1,
    taxRate: 15,
    actionsLeft: 2,
    playerId: null
  },
  {
    id: 1,
    name: "مملكة الشرق",
    gold: 150,
    food: 120,
    industry: 130,
    happiness: 75,
    army: 20,
    farms: 1,
    workshops: 1,
    taxRate: 15,
    actionsLeft: 2,
    playerId: null
  },
  {
    id: 2,
    name: "مملكة الجنوب",
    gold: 155,
    food: 140,
    industry: 105,
    happiness: 78,
    army: 18,
    farms: 2,
    workshops: 1,
    taxRate: 15,
    actionsLeft: 2,
    playerId: null
  },
  {
    id: 3,
    name: "مملكة الغرب",
    gold: 165,
    food: 115,
    industry: 120,
    happiness: 72,
    army: 22,
    farms: 1,
    workshops: 2,
    taxRate: 15,
    actionsLeft: 2,
    playerId: null
  }
];

function createInitialState() {
  return {
    turn: 1,
    currentKingdomIndex: 0,
    winner: null,
    kingdoms: INITIAL_KINGDOMS_TEMPLATE.map((k) => ({ ...k })),
    logs: ["⚔️ بدأت جولة جديدة في الممالك الأربع! اختر مملكتك وابدأ الإدارة."]
  };
}

let gameState = createInitialState();

function pushLog(message) {
  gameState.logs.unshift(`[دور ${gameState.turn}] ${message}`);
  if (gameState.logs.length > 35) {
    gameState.logs.length = 35;
  }
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function checkWinner() {
  const contenders = gameState.kingdoms.filter((k) => k.army > 0 || k.gold > 0 || k.farms > 0);
  if (contenders.length === 1) {
    gameState.winner = contenders[0].name;
    pushLog(`🏆 حققت ${contenders[0].name} السيادة الكاملة وفازت باللعبة!`);
  }
}

function collectTurnIncome(kingdom) {
  const taxMultiplier = kingdom.taxRate / 15;
  const goldGain = Math.round((25 + kingdom.workshops * 18) * taxMultiplier);
  const foodGain = 20 + kingdom.farms * 20;
  const industryGain = 15 + kingdom.workshops * 15;

  let happinessDelta = 0;
  if (kingdom.taxRate === 10) happinessDelta += 4;
  else if (kingdom.taxRate === 25) happinessDelta -= 6;

  if (kingdom.food < kingdom.army * 1.2) {
    happinessDelta -= 5;
    kingdom.army = Math.max(0, kingdom.army - 3);
    pushLog(`⚠️ نقص الطعام في ${kingdom.name} أدى لتراجع الجيش والسعادة.`);
  }

  kingdom.gold += goldGain;
  kingdom.food += foodGain;
  kingdom.industry += industryGain;
  kingdom.happiness = clamp(kingdom.happiness + happinessDelta, 10, 100);
  kingdom.actionsLeft = 2;

  pushLog(
    `📈 دخل ${kingdom.name}: +${goldGain} ذهب، +${foodGain} طعام، +${industryGain} صناعة.`
  );
}

function advanceTurn() {
  if (gameState.winner) return;

  const current = gameState.kingdoms[gameState.currentKingdomIndex];
  collectTurnIncome(current);
  checkWinner();
  if (gameState.winner) return;

  gameState.currentKingdomIndex =
    (gameState.currentKingdomIndex + 1) % gameState.kingdoms.length;

  if (gameState.currentKingdomIndex === 0) {
    gameState.turn += 1;
  }
}

function handleAction(socketId, actionType) {
  if (gameState.winner) {
    return { error: "الجولة انتهت بالفعل! يمكنك بدء جولة جديدة." };
  }

  const activeKingdom = gameState.kingdoms[gameState.currentKingdomIndex];
  if (!activeKingdom || activeKingdom.playerId !== socketId) {
    return { error: "ليس دور مملكتك الآن." };
  }

  if (activeKingdom.actionsLeft <= 0) {
    return { error: "استنفدت حركات هذا الدور. اضغط إنهاء الدور." };
  }

  if (actionType === "buildFarm") {
    if (activeKingdom.gold < 50 || activeKingdom.industry < 30) {
      return { error: "تحتاج إلى 50 ذهب و30 صناعة لبناء مزرعة." };
    }
    activeKingdom.gold -= 50;
    activeKingdom.industry -= 30;
    activeKingdom.farms += 1;
    activeKingdom.actionsLeft -= 1;
    pushLog(`🌾 بنت ${activeKingdom.name} مزرعة جديدة (المجموع: ${activeKingdom.farms}).`);
    return { ok: true };
  }

  if (actionType === "buildWorkshop") {
    if (activeKingdom.gold < 60 || activeKingdom.industry < 20) {
      return { error: "تحتاج إلى 60 ذهب و20 صناعة لبناء ورشة." };
    }
    activeKingdom.gold -= 60;
    activeKingdom.industry -= 20;
    activeKingdom.workshops += 1;
    activeKingdom.actionsLeft -= 1;
    pushLog(`⚒️ بنت ${activeKingdom.name} ورشة جديدة (المجموع: ${activeKingdom.workshops}).`);
    return { ok: true };
  }

  if (actionType === "recruitArmy") {
    if (activeKingdom.gold < 55 || activeKingdom.food < 30) {
      return { error: "تحتاج إلى 55 ذهب و30 طعام لتجنيد 15 جندياً." };
    }
    activeKingdom.gold -= 55;
    activeKingdom.food -= 30;
    activeKingdom.army += 15;
    activeKingdom.actionsLeft -= 1;
    pushLog(`🛡️ جنّدت ${activeKingdom.name} قوة جديدة (+15 جندي، الإجمالي: ${activeKingdom.army}).`);
    return { ok: true };
  }

  if (actionType === "festival") {
    if (activeKingdom.gold < 40 || activeKingdom.food < 25) {
      return { error: "تحتاج إلى 40 ذهب و25 طعام لإقامة احتفال." };
    }
    activeKingdom.gold -= 40;
    activeKingdom.food -= 25;
    activeKingdom.happiness = clamp(activeKingdom.happiness + 12, 10, 100);
    activeKingdom.actionsLeft -= 1;
    pushLog(`🎉 أقامت ${activeKingdom.name} احتفالاً كبيراً (+12% سعادة).`);
    return { ok: true };
  }

  if (actionType === "attackNext") {
    if (activeKingdom.army < 15) {
      return { error: "تحتاج إلى 15 جندياً على الأقل لشن هجوم." };
    }

    const targetIndex = (gameState.currentKingdomIndex + 1) % gameState.kingdoms.length;
    const target = gameState.kingdoms[targetIndex];
    const attackerPower = Math.round(activeKingdom.army * (0.8 + activeKingdom.happiness / 200));
    const defenderPower = Math.round(target.army * (0.8 + target.happiness / 200));

    activeKingdom.actionsLeft -= 1;

    if (attackerPower > defenderPower) {
      const lootGold = Math.min(target.gold, 40);
      const lootFood = Math.min(target.food, 25);
      target.gold -= lootGold;
      target.food -= lootFood;
      activeKingdom.gold += lootGold;
      activeKingdom.food += lootFood;

      const attackerLosses = Math.max(3, Math.round(activeKingdom.army * 0.25));
      const defenderLosses = Math.min(target.army, Math.max(8, Math.round(target.army * 0.45)));
      activeKingdom.army = Math.max(0, activeKingdom.army - attackerLosses);
      target.army = Math.max(0, target.army - defenderLosses);
      target.happiness = clamp(target.happiness - 10, 10, 100);

      pushLog(
        `🗡️ انتصرت ${activeKingdom.name} في هجومها على ${target.name} وغنمت ${lootGold} ذهب و${lootFood} طعام!`
      );
    } else {
      const attackerLosses = Math.min(activeKingdom.army, Math.max(6, Math.round(activeKingdom.army * 0.4)));
      const defenderLosses = Math.max(2, Math.round(target.army * 0.2));
      activeKingdom.army = Math.max(0, activeKingdom.army - attackerLosses);
      target.army = Math.max(0, target.army - defenderLosses);
      activeKingdom.happiness = clamp(activeKingdom.happiness - 8, 10, 100);

      pushLog(
        `🛡️ صدّت ${target.name} هجوم ${activeKingdom.name} بنجاح وكبّدتها خسائر.`
      );
    }

    checkWinner();
    return { ok: true };
  }

  return { error: "حركة غير معروفة." };
}

io.on("connection", (socket) => {
  socket.emit("gameState", gameState);

  socket.on("claimKingdom", (kingdomId) => {
    const target = gameState.kingdoms.find((k) => k.id === Number(kingdomId));
    if (!target) {
      socket.emit("errorMsg", "المملكة غير موجودة.");
      return;
    }

    if (target.playerId && target.playerId !== socket.id) {
      socket.emit("errorMsg", "هذه المملكة محجوزة بلاعب آخر حالياً.");
      return;
    }

    gameState.kingdoms.forEach((k) => {
      if (k.playerId === socket.id) {
        k.playerId = null;
      }
    });

    target.playerId = socket.id;
    pushLog(`👑 تولى قائد جديد قيادة ${target.name}.`);
    io.emit("gameState", gameState);
  });

  socket.on("performAction", (actionType) => {
    const result = handleAction(socket.id, actionType);
    if (result.error) {
      socket.emit("errorMsg", result.error);
      return;
    }
    io.emit("gameState", gameState);
  });

  socket.on("changeTax", (rate) => {
    const allowedRates = [10, 15, 25];
    const numericRate = Number(rate);
    if (!allowedRates.includes(numericRate)) {
      socket.emit("errorMsg", "نسبة الضرائب غير صالحة.");
      return;
    }

    if (gameState.winner) {
      socket.emit("errorMsg", "الجولة انتهت بالفعل.");
      return;
    }

    const activeKingdom = gameState.kingdoms[gameState.currentKingdomIndex];
    if (!activeKingdom || activeKingdom.playerId !== socket.id) {
      socket.emit("errorMsg", "يمكن تغيير الضرائب أثناء دور مملكتك فقط.");
      return;
    }

    activeKingdom.taxRate = numericRate;
    pushLog(`💰 غيّرت ${activeKingdom.name} نسبة الضرائب إلى ${numericRate}%.`);
    io.emit("gameState", gameState);
  });

  socket.on("endTurn", () => {
    if (gameState.winner) {
      socket.emit("errorMsg", "الجولة انتهت بالفعل.");
      return;
    }

    const activeKingdom = gameState.kingdoms[gameState.currentKingdomIndex];
    if (!activeKingdom || activeKingdom.playerId !== socket.id) {
      socket.emit("errorMsg", "ليس دور مملكتك لإنهائه.");
      return;
    }

    advanceTurn();
    io.emit("gameState", gameState);
  });

  socket.on("resetGame", () => {
    const previousOwners = gameState.kingdoms.map((k) => k.playerId);
    gameState = createInitialState();
    gameState.kingdoms.forEach((k, idx) => {
      k.playerId = previousOwners[idx];
    });
    io.emit("gameState", gameState);
  });

  socket.on("disconnect", () => {
    let changed = false;
    gameState.kingdoms.forEach((k) => {
      if (k.playerId === socket.id) {
        k.playerId = null;
        changed = true;
        pushLog(`🔌 غادر قائد ${k.name} وأصبحت متاحة للاعبين.`);
      }
    });
    if (changed) {
      io.emit("gameState", gameState);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Four Kingdoms server running on port ${PORT}`);
});
