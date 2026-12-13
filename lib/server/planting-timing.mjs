// V28 deployment 3WyK1kCGwQtPJpC4Eg7PhbmkSbZv. Keep all scoring and reference ranges server-side.
const model = function model(bands) {
  const water = new Set([
    "慈姑",
    "水芹",
    "茭白",
    "荸荠",
    "莲藕",
    "菱角",
    "西洋菜",
  ]);
  const established = new Set([
    "韭菜",
    "小葱",
    "大葱",
    "芦笋",
    "芦蒿",
    "马兰头",
    "香椿",
    "黄花菜",
  ]);
  const winter = new Set([
    "大蒜",
    "蚕豆",
    "豌豆",
    "菠菜",
    "荠菜",
    "雪里蕻",
    "草头",
    "洋葱",
    "羽衣甘蓝",
  ]);
  const vegetative = new Set([
    "大蒜",
    "生姜",
    "土豆",
    "山药",
    "芋艿",
    "红薯",
    "雪莲果",
    "魔芋",
    "莲藕",
    "荸荠",
    "慈姑",
    "茭白",
    "芦蒿",
    "马兰头",
    "香椿",
    "黄花菜",
    "水芹",
    "紫背天葵",
    "西洋菜",
  ]);
  const tender = new Set(["冰菜", "紫背天葵"]);
  const labels = [
    "不能种",
    "成活风险较高",
    "不建议种",
    "勉强可以",
    "适合",
    "正适合",
  ];
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const node = (b) => (b[1] + b[2]) / 2;
  const validDate = (s) =>
    typeof s === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s + "T00:00:00Z")) &&
    new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
  function daylight(date, lat, day = 0) {
    const d = new Date(Date.parse(date + "T12:00:00Z") + day * 86400000),
      y = d.getUTCFullYear(),
      n =
        (Date.UTC(y, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(y, 0, 1)) /
        86400000;
    const g =
        (2 * Math.PI * n) /
        ((Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86400000),
      dec =
        0.006918 -
        0.399912 * Math.cos(g) +
        0.070257 * Math.sin(g) -
        0.006758 * Math.cos(2 * g) +
        0.000907 * Math.sin(2 * g) -
        0.002697 * Math.cos(3 * g) +
        0.00148 * Math.sin(3 * g),
      p = (clamp(lat, -89.999999, 89.999999) * Math.PI) / 180;
    const a =
      (Math.cos((90.833 * Math.PI) / 180) - Math.sin(p) * Math.sin(dec)) /
      (Math.cos(p) * Math.cos(dec));
    return (24 * Math.acos(clamp(a, -1, 1))) / Math.PI;
  }
  function solarInfo(c) {
    if (c.latitude == null || !validDate(c.date)) return null;
    const lat = c.hemisphere === "S" ? -c.latitude : c.latitude,
      series = Array.from({ length: 366 }, (_, i) => daylight(c.date, lat, i)),
      round = (x) => Math.round(x * 10) / 10;
    let name = "低纬地区，日长季节变化较小";
    if (Math.abs(lat) >= 15) {
      const month = new Date(c.date + "T12:00:00Z").getUTCMonth() + 1,
        mm = lat < 0 ? ((month + 5) % 12) + 1 : month;
      name =
        mm === 12 || mm <= 2
          ? "天文冬半年（冬季月份）"
          : mm <= 5
            ? "春季月份"
            : mm <= 8
              ? "夏季月份"
              : "秋季月份";
    }
    return {
      now: round(series[0]),
      d30: round(series[30]),
      d60: round(series[60]),
      trend:
        series[60] > series[0] + 0.2
          ? "白昼总体延长"
          : series[60] < series[0] - 0.2
            ? "白昼总体缩短"
            : "白昼变化较小",
      season: name,
      lat,
      series,
    };
  }
  function tempAt(b, day) {
    const i = day <= 30 ? 0 : 1,
      f = clamp((day - i * 30) / 30, 0, 1);
    return node(b[i]) + (node(b[i + 1]) - node(b[i])) * f;
  }
  function season(b, trend, c, solar) {
    const a = node(b[0]),
      m = node(b[1]),
      z = node(b[2]),
      delta = z - a,
      events = [];
    const coldTurn = m <= Math.min(a, z) - 2.5 && m <= 10,
      heatTurn = m >= Math.max(a, z) + 2.5 && m >= 23;
    const endCold = z <= m - 2.5 && z <= 10 && trend === "up",
      endHeat = z >= m + 2.5 && z >= 23 && trend === "down";
    const flatCold = m <= 8 && z <= 8 && a >= m + 2.5 && trend === "up",
      flatHeat = m >= 25 && z >= 25 && a <= m - 2.5 && trend === "down";
    if (coldTurn || endCold || flatCold)
      events.push({
        type: "cold",
        day: coldTurn ? 30 : 60,
        temp: c.low,
        source: c.low == null ? "未填年度最低温" : "常年最低温",
      });
    if (heatTurn || endHeat || flatHeat)
      events.push({
        type: "heat",
        day: heatTurn ? 30 : 60,
        temp: c.high,
        source: c.high == null ? "未填年度最高温" : "常年最高温",
      });
    let label =
      coldTurn || endCold || flatCold
        ? "将经历寒冷低谷，随后回暖"
        : heatTurn || endHeat || flatHeat
          ? "将经历高温峰值，随后降温"
          : trend === "up"
            ? z <= 8
              ? "寒冷期向回暖期过渡"
              : z >= 25
                ? "进入或延续高温期"
                : "回暖生长期"
            : trend === "down"
              ? z >= 25
                ? "高温期向冷凉期过渡"
                : z <= 8
                  ? "进入或延续寒冷期"
                  : "降温进入冷凉期"
              : (z < 8 ? "寒冷" : z >= 25 ? "温热" : "温和") + "气候相对稳定期";
    // Solar season is corroborative, never substitutes for temperatures.
    if (solar) label += "（" + solar.season + "；" + solar.trend + "）";
    return {
      a,
      m,
      z,
      trend,
      label,
      events,
      climate: c,
      before:
        delta >= 3
          ? "前60天总体回暖"
          : delta <= -3
            ? "前60天总体降温"
            : "前60天气温变化较小",
    };
  }
  function kind(r) {
    if (["榨菜", "苤蓝", "莴苣", "儿菜", "大葱", "小葱", "芦笋"].includes(r.n))
      return "stem";
    const e = r.e[0] || "";
    if (/果实|果荚|嫩荚|豆粒|种子|幼嫩果/.test(e)) return "fruit";
    if (/花蕾|花球|花薹|嫩薹|腋芽叶球|叶球/.test(e)) return "flower";
    if (/肉质根|块根|块茎|球茎|根状茎|鳞茎|根茎/.test(e)) return "root";
    if (/葱白|假茎|膨大.*茎|肉质茎|嫩茎|叶柄/.test(e)) return "stem";
    return "leaf";
  }
  const stagePriority = {
    leaf: [
      "leaf_harvest",
      "leaf_growth",
      "shoot_growth",
      "vegetative_growth",
      "petiole_growth",
      "edible_part_formation",
    ],
    stem: [
      "edible_part_formation",
      "stem_growth",
      "shoot_growth",
      "petiole_growth",
      "vegetative_growth",
      "leaf_harvest",
    ],
    root: [
      "root_formation",
      "root_growth",
      "tuberous_root_formation",
      "tuber_formation",
      "corm_formation",
      "rhizome_formation",
      "rhizome_growth",
      "edible_part_formation",
    ],
    fruit: [
      "fruiting",
      "pod_formation",
      "flowering_pod_formation",
      "flowering",
      "edible_part_formation",
    ],
    flower: [
      "head_formation",
      "flowering",
      "flower_bud_init",
      "edible_part_formation",
    ],
  };
  function productPoint(r, k) {
    const order = stagePriority[k];
    return (
      r.pts
        .filter(
          (p) =>
            p.use === "advisory" &&
            p.medium === "air" &&
            p.metric === "optimal_range" &&
            Number.isFinite(p.min_c) &&
            Number.isFinite(p.max_c) &&
            order.includes(p.stage),
        )
        .sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage))[0] ||
      null
    );
  }
  function hit(p, x) {
    return p.comparison === "lt"
      ? x < p.threshold_c
      : p.comparison === "lte"
        ? x <= p.threshold_c
        : p.comparison === "gt"
          ? x > p.threshold_c
          : p.comparison === "gte"
            ? x >= p.threshold_c
            : false;
  }
  function validRecent(a, b) {
    return (
      Number.isFinite(a) && Number.isFinite(b) && a >= -80 && b <= 65 && a <= b
    );
  }
  function rate(t, lo, hi, base, top) {
    if (t <= base || t >= top) return 0;
    if (t >= lo && t <= hi) return 1;
    if (t < lo) return clamp((t - base) / Math.max(1, lo - base), 0, 1);
    return clamp((top - t) / Math.max(1, top - hi), 0, 1);
  }
  function score(r, b, trend, c, solar = null) {
    const s = season(b, trend, c, solar),
      k = kind(r),
      per = established.has(r.n),
      overwinter = winter.has(r.n),
      prop = vegetative.has(r.n) || per,
      cool =
        r.season.includes("cool_season") && !r.season.includes("warm_season"),
      warm =
        r.season.includes("warm_season") && !r.season.includes("cool_season"),
      pt = productPoint(r, k);
    const lo = r.lo,
      hi = r.hi,
      base = r.sl ?? Math.max(0, lo - (warm ? 9 : 10)),
      top = r.sh ?? hi + 9;
    const soilRef = r.pts.find(
      (p) =>
        p.stage === "germination" &&
        p.medium === "soil" &&
        p.metric === "reference_range" &&
        Number.isFinite(p.min_c) &&
        Number.isFinite(p.max_c),
    );
    const gl = r.gm ?? lo,
      gh = r.gx ?? hi,
      gb = soilRef?.min_c ?? Math.max(0, gl - (cool ? 10 : 8)),
      gt = soilRef?.max_c ?? gh + 7;
    const gd = prop ? 0 : (r.gd ?? 6),
      sd = prop ? Math.min(r.sd ?? 12, 20) : Math.max(6, r.sd ?? 15),
      duration = per ? sd + gd : r.u === "day" ? r.d1 : sd + gd + 30,
      need = Math.max(gd + sd, duration);
    const dailySpread = (b[0][2] - b[0][1]) / 2;
    let germ = 0,
      progress = 0,
      estDay = null,
      emergeDay = prop ? 0 : null,
      harvestDay = null,
      injured = false,
      major = false,
      quality = false,
      stopped = 0,
      eventsSeen = [],
      notes = [],
      stars = 5,
      why = "",
      stageTrace = [];
    for (let day = 0; day <= 60; day++) {
      const t = tempAt(b, day);
      if (emergeDay === null) {
        germ += rate(t, gl, gh, gb, gt);
        if (germ >= gd) {
          emergeDay = day;
          progress = gd;
        }
      } else {
        const stageProduct = !per && progress >= Math.max(gd + sd, need * 0.65),
          rr =
            stageProduct && pt
              ? rate(
                  t,
                  pt.min_c,
                  pt.max_c,
                  Math.min(base, pt.min_c - 1),
                  Math.max(top, pt.max_c + 1),
                )
              : rate(t, lo, hi, base, top);
        progress += rr;
        if (rr === 0) stopped++;
        if (
          stageProduct &&
          r.pts.some(
            (p) =>
              p.use === "advisory" &&
              p.medium === "air" &&
              p.metric === "quality_risk" &&
              (!pt || p.stage === pt.stage) &&
              hit(p, t),
          )
        )
          quality = true;
        if (estDay === null && progress >= gd + sd) estDay = day;
        if (progress >= need) harvestDay = day;
      }
      stageTrace.push({
        day,
        t,
        progress,
        emerged: emergeDay !== null,
        est: estDay !== null,
      });
      if (harvestDay !== null && !per) break;
      for (const ev of s.events.filter((x) => x.day === day)) {
        if (per && estDay !== null) continue;
        const x =
          ev.temp ?? (ev.type === "cold" ? t - dailySpread : t + dailySpread);
        if (ev.type === "cold") {
          const lethal = r.ll,
            damage = r.frost ?? (warm || tender.has(r.n) ? 0 : null);
          const exposed = emergeDay !== null || prop;
          if (exposed && lethal !== null && x <= lethal) {
            major = true;
            eventsSeen.push(
              "推断寒冷低谷最低温 " + x + "℃，触及成活参考边界。",
            );
          } else if (exposed && damage !== null && x <= damage) {
            if (estDay === null) {
              injured = true;
              if (!overwinter && (damage - x >= 2 || warm || tender.has(r.n)))
                major = true;
            } else if (!overwinter) {
              injured = true;
            }
            eventsSeen.push(
              "推断寒冷低谷最低温 " +
                x +
                "℃；" +
                (estDay === null
                  ? "届时尚未形成足够健壮的植株。"
                  : "届时已建株，仍可能发生地上部冻害。"),
            );
          } else if (!exposed) {
            eventsSeen.push(
              "寒冷低谷到来时预计尚未出苗，低温延迟出苗，种子存活不等于成功种植。",
            );
          } else if (!per && !overwinter && estDay === null && x < 0) {
            injured = true;
            eventsSeen.push(
              "寒冷低谷到来时幼苗尚未建株，耐寒参数不足以确认安全越冬。",
            );
          }
        } else {
          if (r.lh !== null && x >= r.lh) {
            major = true;
            eventsSeen.push("推断高温峰值 " + x + "℃，触及高温成活参考边界。");
          } else if (
            (r.scorch !== null && x >= r.scorch) ||
            (cool && x >= 35)
          ) {
            injured = true;
            eventsSeen.push("推断高温峰值 " + x + "℃，可能造成热害。");
          }
        }
      }
    }
    const nowL = b[0][1],
      nowH = b[0][2];
    if ((r.ll !== null && nowH <= r.ll) || (r.lh !== null && nowL >= r.lh)) {
      stars = 0;
      why = "最近整段日温已超出致死温度参考。";
    } else if (
      (r.ll !== null && nowL <= r.ll) ||
      (r.lh !== null && nowH >= r.lh) ||
      (r.frost !== null && nowL <= r.frost) ||
      (r.scorch !== null && nowH >= r.scorch) ||
      major
    ) {
      stars = 1;
      why = major
        ? "预计在收获或建株前遭遇严寒或高温，成活风险较高。"
        : "最近最低或最高气温触及伤害参考。";
    } else if (warm && s.a < base && s.m < base && s.z < lo) {
      stars = 2;
      why = "当前及随后气温不足以正常播种或建株，回暖前不建议种植。";
    } else if (emergeDay === null || emergeDay > 28) {
      stars = 2;
      why = "预计出苗过慢或长时间不能出苗，现在播种收益低。";
    } else if (injured && !overwinter) {
      stars = 2;
      why = "寒暑极值可能伤害尚未成熟的植株，正常采收机会较低。";
    } else if (
      s.events.some((e) => e.type === "cold") &&
      estDay === null &&
      !per &&
      r.n !== "大蒜"
    ) {
      stars = 2;
      why = "寒冷期前后有效生长时间不足，难以建立可安全越冬的植株。";
    } else if (per) {
      if (estDay !== null) {
        stars = estDay <= sd + 7 ? 5 : 4;
        why = "有足够有效生长时间建立根系；不要求当季采收。";
      } else {
        stars = 2;
        why = "近期温度不足以完成定植建株，建议等待回暖。";
      }
    } else if (harvestDay !== null) {
      stars = quality ? 3 : harvestDay <= need * 1.2 ? 5 : 4;
      why = quality
        ? "预计可食用采收，但有已知品质风险。"
        : stars === 5
          ? "预计在不利气候到来前完成正常采收。"
          : "有效生长速度较慢，预计仍能正常采收。";
    } else {
      const heatExit =
        trend === "up" &&
        cool &&
        s.z >= (pt?.max_c ?? hi) - 2.5 &&
        (c.high === null || c.high >= hi + 3);
      const coldExit =
        trend === "down" &&
        warm &&
        s.z <= (pt?.min_c ?? lo) + 2.5 &&
        (c.low === null || c.low <= lo - 3);
      const directionGood =
        (trend === "up" && s.z < lo) || (trend === "down" && s.z > hi);
      const remaining = need - progress;
      if ((heatExit || coldExit) && remaining > 15) {
        stars = 2;
        why = "剩余生长需求较多，后续气候正离开适宜窗口，难以正常收获。";
      } else if (trend === "stable" && (s.z <= base || s.z >= top)) {
        stars = 2;
        why = "后续气温预计稳定在生长停滞范围，难以完成采收。";
      } else if (
        overwinter &&
        (estDay !== null || (r.n === "大蒜" && progress >= 4)) &&
        s.events.some((e) => e.type === "cold") &&
        trend === "up" &&
        !major
      ) {
        stars = 4;
        why = "适合耐寒越冬类型，寒冷期生长慢或暂停，回暖后继续生长。";
      } else if (
        s.events.some((e) => e.type === "cold") &&
        progress < gd + sd + Math.max(6, need * 0.15)
      ) {
        stars = 2;
        why = "经过寒冷低谷后有效生长时间仍明显不足，当前种植价值较低。";
      } else if ((s.z >= lo && s.z <= hi) || directionGood) {
        if (estDay === null) {
          stars = 2;
          why = "近期有效建株时间不足，建议等到更适宜的温度再种。";
        } else if (quality) {
          stars = 3;
          why = "预计后续可采收，但已经出现食用部位品质风险。";
        } else {
          stars = progress >= 55 && !injured ? 5 : 4;
          why =
            stars === 5
              ? "已知阶段生长适宜，后续气候方向与作物需求相符。"
              : "生长进度较慢，但后续有适宜气候窗口，可望正常收获。";
        }
      } else {
        stars = 2;
        why = "目前尚未达到采收需求，后续气温也不支持足够的有效生长。";
      }
    }
    if (
      overwinter &&
      c.low !== null &&
      s.events.some((e) => e.type === "cold") &&
      r.ll !== null &&
      c.low <= r.ll &&
      stars >= 4
    ) {
      stars = 1;
      why = "预计经历的冬季最低温触及该作物成活参考边界。";
    }
    if (water.has(r.n)) {
      if (stars > 4) stars = 4;
      notes.push("水生蔬菜为空气温度初评，需结合水温。");
    }
    if (per) notes.push("以定植、养根为目标，而非当季采收。");
    // Photoperiod at sensitive stage. Observed temperature window 0–60 days only.
    if (
      solar &&
      !per &&
      r.photo !== "day_neutral" &&
      r.photo !== "unknown" &&
      r.trigger?.length
    ) {
      const stage = r.trigger,
        crit = r.crit,
        bulb = stage.includes("bulb_formation"),
        tuber =
          stage.includes("tuberization") || stage.includes("corm_formation"),
        bolt =
          stage.includes("bolting") &&
          !bulb &&
          !tuber &&
          !["芥蓝", "菜心"].includes(r.n) &&
          ["leaf", "root", "stem", "flower"].includes(k),
        fruit =
          !bolt &&
          !bulb &&
          !tuber &&
          stage.includes("flowering") &&
          k === "fruit";
      const active = stageTrace.filter(
        (v) =>
          v.emerged &&
          (bolt
            ? v.progress >= gd + sd * 0.55
            : v.progress >=
              Math.max(gd + sd, need * (bulb || tuber ? 0.5 : 0.55))) &&
          v.t > base,
      );
      const range = (arr) => {
        const values = arr.map((v) => solar.series[v.day]);
        return (
          Math.min(...values).toFixed(1) +
          "～" +
          Math.max(...values).toFixed(1) +
          "小时"
        );
      };
      if (active.length) {
        notes.push(
          "预计光周期敏感阶段（前60天内）：第" +
            (active[0].day + 1) +
            "～" +
            (active[active.length - 1].day + 1) +
            "天，白昼约" +
            range(active) +
            "。",
        );
        if (crit != null && ["long_day", "short_day"].includes(r.photo)) {
          const thresholdHit = (v) =>
            r.photo === "long_day"
              ? solar.series[v.day] >= crit
              : solar.series[v.day] <= crit;
          if (bolt) {
            const coldHistory =
              stageTrace.filter((v) => v.emerged && v.t >= 0 && v.t <= 10)
                .length >= 10;
            const needsCold = [
              "包菜",
              "大白菜",
              "牛蒡",
              "芹菜",
              "白萝卜",
              "樱桃萝卜",
              "甜菜根",
              "榨菜",
              "儿菜",
              "雪里蕻",
              "芥菜",
            ].includes(r.n);
            const riskDays = active.filter(
              (v) =>
                thresholdHit(v) &&
                (needsCold
                  ? coldHistory && v.t >= lo - 2
                  : v.t >= lo &&
                    (v.t >= hi - 3 || coldHistory || r.n === "菠菜")),
            );
            if (riskDays.length >= 7) {
              const early =
                riskDays.filter((v) => v.progress < need * 0.65).length >= 7;
              notes.push(
                "敏感期连续/累计达到参考日长 " +
                  crit +
                  " 小时的风险天数约 " +
                  riskDays.length +
                  " 天，温度条件亦可能促进提前抽薹；品种存在差异。",
              );
              if (stars >= 4) {
                stars = early ? 2 : 3;
                why = early
                  ? "预计在食用部位充分形成前出现较高抽薹风险，难以正常采收。"
                  : "预计采收前存在抽薹和口感下降风险。";
              }
            }
          } else if (bulb || tuber || fruit) {
            const suitable = active.filter(thresholdHit).length;
            notes.push(
              "该食用部位形成的参考日长为" +
                (r.photo === "long_day" ? "不少于" : "不超过") +
                crit +
                "小时；已知敏感期约" +
                suitable +
                "/" +
                active.length +
                "天达到参考条件。",
            );
            if (
              harvestDay !== null &&
              active.length >= 10 &&
              suitable / active.length < 0.2 &&
              stars >= 4
            ) {
              stars = 4;
              why =
                "温度适宜，但食用部位形成的日长条件偏离参考范围，可能延迟或降低产量。";
            }
          }
        }
      }
      // Beyond day 60, use bounded stage windows, not a fabricated daily temperature forecast.
      if (harvestDay === null && need > progress && stars >= 2) {
        const startProgress = bolt
          ? gd + sd * 0.55
          : Math.max(gd + sd, need * (bulb || tuber ? 0.5 : 0.55));
        const from = Math.min(
          365,
          Math.max(61, 60 + Math.ceil(Math.max(0, startProgress - progress))),
        );
        const to = Math.min(
          365,
          Math.max(
            from + 14,
            60 + Math.ceil(Math.max(0, need - progress) * 2.0),
          ),
        );
        if (from < 365 && to >= from) {
          const hours = solar.series.slice(from, to + 1);
          notes.push(
            "60天后敏感阶段仅作范围估计：第" +
              (from + 1) +
              "～" +
              (to + 1) +
              "天，天文白昼约" +
              Math.min(...hours).toFixed(1) +
              "～" +
              Math.max(...hours).toFixed(1) +
              "小时；实际生长进度受后续气温影响，不据此硬性降星。",
          );
        }
      }
      if (crit === null && r.pn)
        notes.push("光周期：" + r.pn + "（无统一临界日长，不自动扣星）。");
    } else if (
      !solar &&
      r.photo !== "day_neutral" &&
      r.photo !== "unknown" &&
      r.trigger?.length &&
      stars >= 4
    ) {
      notes.push("未填写纬度，未对光周期作定量评分。");
    }
    notes.push(
      "前60天有效生长量约 " +
        Math.round(progress) +
        " 个适温等效日（模型估算）；" +
        (emergeDay === null
          ? "未预计出苗"
          : prop
            ? "按营养繁殖或定植估算"
            : "预计出苗约第 " + (emergeDay + 1) + " 天") +
        "；" +
        (estDay === null
          ? "尚未达到建株需求"
          : "约第 " + (estDay + 1) + " 天达到建株需求") +
        "。",
    );
    if (stopped > 0)
      notes.push("估计有 " + stopped + " 天接近生长停滞，未计入正常生长进度。");
    notes.push(...eventsSeen);
    if (r.sl === null || r.sh === null || (r.gm === null && !prop))
      notes.push("部分温度边界使用基于生长适温的保守估算，非已验证品种阈值。");
    if (!harvestDay && need > 60)
      notes.push(
        "60天以后按气候方向和适温窗口判断，不虚构具体日温或采收日期。",
      );
    if (s.events.length && s.events.some((e) => e.temp === null))
      notes.push(
        "未填写对应年度极值，按最近昼夜温差粗估，不能排除更严重的极端气温。",
      );
    return {
      name: r.n,
      edible: r.e,
      cycle:
        r.d1 === r.d2
          ? r.d1 + (r.u === "year" ? "年" : "天")
          : r.d1 + "～" + r.d2 + (r.u === "year" ? "年（首次采收）" : "天"),
      stars,
      label: labels[stars],
      why,
      notices: notes,
      water: water.has(r.n),
      long: need > 60,
      per,
      harvestDay,
    };
  }
  return {
    bands,
    score,
    season,
    validRecent,
    node,
    tempAt,
    validDate,
    daylight,
    solarInfo,
  };
};
const M = model([
  ["-20℃以下", -25, -20],
  ["-20～-15℃", -20, -15],
  ["-15～-10℃", -15, -10],
  ["-10～-5℃", -10, -5],
  ["-5～0℃", -5, 0],
  ["0～5℃", 0, 5],
  ["5～10℃", 5, 10],
  ["10～15℃", 10, 15],
  ["15～20℃", 15, 20],
  ["20～25℃", 20, 25],
  ["25～30℃", 25, 30],
  ["30～35℃", 30, 35],
  ["35～40℃", 35, 40],
  ["40℃以上", 40, 45],
]);
function completeInput(x, bands) {
  return (
    x &&
    [x.recentLow, x.recentHigh, x.low, x.high, x.latitude].every(
      Number.isFinite,
    ) &&
    x.recentLow >= -80 &&
    x.recentHigh <= 65 &&
    x.recentLow <= x.recentHigh &&
    x.low >= -80 &&
    x.high <= 65 &&
    x.low <= x.high &&
    x.latitude >= 0 &&
    x.latitude <= 90 &&
    ["N", "S"].includes(x.hemisphere) &&
    typeof x.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
    Number.isFinite(Date.parse(x.date + "T00:00:00Z")) &&
    new Date(x.date + "T00:00:00Z").toISOString().slice(0, 10) === x.date &&
    Number.isInteger(x.d30) &&
    Number.isInteger(x.d60) &&
    x.d30 >= 0 &&
    x.d30 < bands.length &&
    x.d60 >= 0 &&
    x.d60 < bands.length
  );
}
function inferTrend(x, bands) {
  const mid = (b) => (b[1] + b[2]) / 2,
    a = (x.recentLow + x.recentHigh) / 2,
    m = mid(bands[x.d30]),
    z = mid(bands[x.d60]);
  const observed = 0.8 * (z - m) + 0.2 * (m - a),
    lat = x.latitude;
  const date = new Date(x.date + "T12:00:00Z"),
    year = date.getUTCFullYear(),
    days = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000,
    doy = (date.getTime() - Date.UTC(year, 0, 1)) / 86400000;
  const peak = x.hemisphere === "S" ? 23 : 205,
    range = Math.min(45, x.high - x.low),
    weight = Math.max(0, Math.min(1, (lat - 10) / 20)),
    curve = (d) => Math.cos((2 * Math.PI * (d - peak)) / days),
    seasonal = (curve(doy + 90) - curve(doy + 60)) * range * 0.5 * weight;
  let change;
  if (lat <= 10) change = observed;
  else if (z <= x.low + 6 && seasonal > 0.75) change = Math.max(2, seasonal);
  else if (z >= x.high - 6 && seasonal < -0.75) change = Math.min(-2, seasonal);
  else if (
    weight >= 0.65 &&
    Math.sign(seasonal) !== Math.sign(observed) &&
    Math.abs(seasonal) >= 1.5 &&
    Math.abs(observed) <= 7.5
  )
    change = seasonal;
  else change = (1 - 0.7 * weight) * observed + 0.7 * weight * seasonal;
  if (z >= x.high && change > 0) change = 0;
  if (z <= x.low && change < 0) change = 0;
  return change >= 1.5 ? "up" : change <= -1.5 ? "down" : "stable";
}
function usefulBasis(x, input, r) {
  const notes = Array.isArray(x.notices) ? x.notices : [],
    parts = [],
    add = (s) => {
      if (s && !parts.includes(s)) parts.push(s);
    };
  const fmt = (n) =>
    Number.isFinite(n) ? String(Math.round(n * 10) / 10) : "—";
  const find = (s) => notes.find((n) => n.includes(s)),
    why = x.why || "";
  const day = (n, pat) => n?.match(pat)?.[1];
  if (r && input) {
    const [lo, hi, gm, gx] = r,
      means = [
        (input.a + input.z) / 2,
        (input.m[1] + input.m[2]) / 2,
        (input.d[1] + input.d[2]) / 2,
      ],
      below = means.filter((t) => t < lo).length,
      above = means.filter((t) => t > hi).length;
    const relation =
      below === 3
        ? "三个气温节点均低于生长适温，生长速度受限。"
        : above === 3
          ? "三个气温节点均高于生长适温，需注意热害及生长停滞。"
          : below && above
            ? "预计气温会跨越适温范围，生长条件有明显变化。"
            : below
              ? "部分时段偏冷，生长可能减慢。"
              : above
                ? "部分时段偏热，生长可能受影响。"
                : "三个气温节点的代表性日均温均在生长适温范围内。";
    add(
      "生长适温参考 " +
        lo +
        "～" +
        hi +
        "℃；近期日均温约 " +
        fmt(means[0]) +
        "℃，30、60天后分别为 " +
        input.m[0] +
        "、" +
        input.d[0] +
        "。" +
        relation,
    );
  }
  const cold = notes.find(
      (s) => s.includes("寒冷低谷最低温") || s.includes("冬季最低温"),
    ),
    heat = find("高温峰值");
  if (cold) {
    const t = cold.match(/最低温\s*(-?\d+(?:\.\d+)?)\s*℃/),
      temp = t ? "预计低谷最低温约 " + t[1] + "℃，" : "预计遭遇低温，";
    if (cold.includes("成活参考边界"))
      add(temp + "达到成活风险参考边界，植株可能冻死。");
    else if (cold.includes("尚未形成"))
      add(temp + "届时植株尚未长健壮，可能受冻，回暖后恢复生长也需要时间。");
    else if (cold.includes("冻害"))
      add(temp + "即使已建株，地上部仍可能发生冻害。");
    else add(temp + "需防冻害。");
  } else if (
    notes.some((s) => s.includes("尚未出苗") && s.includes("寒冷低谷"))
  )
    add("寒冷低谷来临前可能尚未出苗，低温会推迟出苗。");
  if (heat) {
    const t = heat.match(/高温峰值\s*(-?\d+(?:\.\d+)?)\s*℃/);
    add(
      (t ? "预计高峰最高温约 " + t[1] + "℃，" : "预计出现高温，") +
        (heat.includes("成活参考边界")
          ? "达到成活风险参考边界，可能造成植株死亡。"
          : "可能造成热害，妨碍正常生长。"),
    );
  }
  const progress = find("有效生长量约"),
    stop = find("接近生长停滞"),
    germ = day(progress, /预计出苗约第\s*(\d+)\s*天/),
    est = day(progress, /约第\s*(\d+)\s*天达到建株需求/),
    effective = day(progress, /有效生长量约\s*(\d+)\s*个/),
    halt = day(stop, /估计有\s*(\d+)\s*天/);
  const p = [];
  if (progress?.includes("未预计出苗")) p.push("预计前60天难以出苗");
  else if (germ) p.push("预计约第" + germ + "天出苗");
  if (
    r &&
    r[2] != null &&
    r[3] != null &&
    (progress?.includes("未预计出苗") || (germ && Number(germ) > 10))
  )
    p.push("发芽适温参考" + r[2] + "～" + r[3] + "℃");
  if (est) p.push("约第" + est + "天长成较健壮植株");
  else if (progress?.includes("尚未达到建株需求") && x.stars <= 4)
    p.push("前60天可能尚未长成健壮植株");
  if (x.harvestDay != null && !x.per)
    p.push("预计约第" + (x.harvestDay + 1) + "天达到首次采收需求");
  else if (effective && x.stars <= 4 && !x.per)
    p.push("前60天累计生长量约相当于" + effective + "个适温生长日");
  if (halt && Number(halt) > 0) p.push("约" + halt + "天生长接近停止");
  if (p.length) add(p.join("；") + "。");
  const photo = find("风险天数"),
    form = find("已知敏感期约"),
    sensitive = find("预计光周期敏感阶段");
  if (photo) {
    const t = photo.match(/参考日长\s*(\d+(?:\.\d+)?)\s*小时/),
      days = photo.match(/风险天数约\s*(\d+)\s*天/);
    add(
      "抽薹敏感期" +
        (t ? "白昼达到约" + t[1] + "小时的参考日长" : "日长不利") +
        (days ? "，预计风险时段约" + days[1] + "天" : "") +
        "；结合气温，可能提前抽薹" +
        (x.stars === 2 ? "，影响食用部位形成" : "，影响口感") +
        "。",
    );
  } else if (form) {
    const t = form.match(
      /参考日长为([^；]+)；已知敏感期约(\d+)\/(\d+)天达到参考条件/,
    );
    if (t && why.includes("日长"))
      add(
        "食用部位形成期参考日长" +
          t[1] +
          "，预计仅" +
          t[2] +
          "/" +
          t[3] +
          "天达到，可能延迟采收或减少产量。",
      );
  } else if (sensitive && x.stars >= 3 && why.includes("越冬")) {
    const m = sensitive.match(/白昼约([^。]+)小时/);
    if (m)
      add("预计相关生长阶段白昼约" + m[1] + "小时，当前主要限制仍是低温。");
  }
  if (x.water) add("此结果按空气温度初评，实际还需结合水温。");
  if (x.per) add("多年生类型以定植、养根为判断目标，不要求当季收获。");
  if (x.rawStars === 0 && !cold && !heat)
    add("当前气温已超出成活参考范围，不建议现在种植。");
  if (!parts.length && why) add(why);
  return parts;
}

export function validInput(input) {
  return Boolean(completeInput(input, M.bands));
}

export function evaluateTiming(input, rows) {
  if (!validInput(input)) throw new RangeError("Invalid timing input");
  const { recentLow: a, recentHigh: z, d30, d60 } = input;
  const trend = inferTrend(input, M.bands);
  const b = [["最近", a, z], M.bands[d30], M.bands[d60]];
  const solar = M.solarInfo(input);
  const s = M.season(b, trend, input, solar);
  const results = rows
    .map((r) => {
      const x = M.score(r, b, trend, input, solar);
      const stars = Math.max(1, x.stars);
      const basis = usefulBasis(
        { ...x, rawStars: x.stars, stars },
        { a, z, m: b[1], d: b[2] },
        [r.lo, r.hi, r.gm, r.gx],
      );
      return {
        id: r.id,
        aliases: r.aliases,
        name: x.name,
        edible: x.edible,
        cycle: x.cycle,
        stars,
        why: x.why,
        water: x.water,
        basis,
        rawStars: x.stars,
      };
    })
    .sort(
      (a, b) =>
        b.rawStars - a.rawStars || a.name.localeCompare(b.name, "zh-CN"),
    );
  return {
    trend,
    label: s.label,
    before: s.before,
    events: s.events,
    solar: { now: solar.now, d30: solar.d30, d60: solar.d60 },
    results,
  };
}
