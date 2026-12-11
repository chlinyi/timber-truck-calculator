(function () {
  "use strict";

  function numeric(value, label) {
    if (typeof value === "string") {
      value = value.trim();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) {
        throw new RangeError(label + "请填写有效数字");
      }
      value = Number(value);
    }
    if (!Number.isFinite(value)) throw new RangeError(label + "请填写有效数字");
    return value;
  }

  function positive(value, label) {
    const result = numeric(value, label);
    if (result <= 0) throw new RangeError(label + "必须大于 0");
    return result;
  }

  // GB/T 4814-2013, §§3–4. Inputs are the graded dimensions from inspection.
  function logVolume(length, diameter) {
    const decimetres = length * 10;
    if (length < 0.5 || length > 20) throw new RangeError("原木检尺长范围为 0.5–20 米");
    if (!Number.isInteger(decimetres) || (length >= 2 && decimetres % 2 !== 0)) {
      throw new RangeError("检尺长在 2 米以下按 0.1 米进级，2 米起按 0.2 米进级");
    }
    const minDiameter = length < 2 ? 8 : length > 10 ? 14 : 4;
    if (diameter < minDiameter || diameter > 120) {
      throw new RangeError("该长度的原木检尺径范围为 " + minDiameter + "–120 厘米");
    }
    if (!Number.isInteger(diameter) || (diameter >= 14 && diameter % 2 !== 0)) {
      throw new RangeError("检尺径在 4–13 厘米按 1 厘米进级，14 厘米起按偶数进级");
    }
    if (length < 2 || length > 10) {
      // 0.8 × L × (D + L/2)² / 10000, in integer thousandths before division.
      const numerator = decimetres * (20 * diameter + decimetres) ** 2;
      return Math.round(numerator / 50000) / 1000;
    }
    const adjustedDiameter = diameter <= 13
      ? diameter + 0.45 * length + 0.2
      : diameter + 0.5 * length + 0.005 * length ** 2
        + 0.000125 * length * (14 - length) ** 2 * (diameter - 10);
    const raw = 0.7854 * length * adjustedDiameter ** 2 / 10000;
    const scale = diameter <= 7 ? 10000 : 1000;
    return Math.round(raw * scale) / scale;
  }

  // LY/T 1293-2022. The diameter is measured at the middle of the graded length.
  function poleVolume(length, diameter) {
    if (!Number.isInteger(length) || length < 3 || length > 35) {
      throw new RangeError("原条检尺长请填写 3–35 米的整数");
    }
    if (diameter < 6 || diameter > 50 || diameter % 2 !== 0) {
      throw new RangeError("原条中央检尺径请填写 6–50 厘米的偶数");
    }
    // 0.7854 × D² × L / 10000, rounded per stem to four decimal places.
    return Math.round(7854 * diameter ** 2 * length / 10000) / 10000;
  }

  // Use decimal arithmetic for dimension products and cent rounding.
  function decimalProduct(values, scale, places) {
    let coefficient = 1n;
    for (const value of values) {
      const [mantissa, exponent = "0"] = String(value).split("e");
      const [whole, fraction = ""] = mantissa.split(".");
      coefficient *= BigInt(whole + fraction);
      scale += fraction.length - Number(exponent);
    }
    if (places !== undefined && scale > places) {
      const divisor = 10n ** BigInt(scale - places);
      coefficient = (coefficient + divisor / 2n) / divisor;
      scale = places;
    }
    const result = Number(coefficient.toString() + "e" + String(-scale));
    if (!Number.isFinite(result) || (result === 0 && coefficient !== 0n)) {
      throw new RangeError("结果超出可计算的数值范围");
    }
    return result;
  }

  function calculate(input) {
    if (!input || typeof input !== "object") throw new TypeError("请填写木料规格");
    const length = positive(input.lengthM, "长度");
    const quantity = numeric(input.quantity, "数量");
    if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError("数量必须为正整数");

    let unitVolume;
    switch (input.kind) {
      case "log":
        unitVolume = logVolume(length, positive(input.diameterCm, "检尺径"));
        break;
      case "pole":
        unitVolume = poleVolume(length, positive(input.diameterCm, "中央检尺径"));
        break;
      case "board": {
        const width = positive(input.widthCm, "宽度");
        const thickness = positive(input.thicknessCm, "厚度");
        unitVolume = decimalProduct([length, width, thickness], 4);
        break;
      }
      default:
        throw new RangeError("请选择原木、原条或板材");
    }
    const volume = decimalProduct([unitVolume, quantity], 0);
    let amount = null;
    if (input.price != null && !(typeof input.price === "string" && input.price.trim() === "")) {
      const price = numeric(input.price, "单价");
      if (price < 0) throw new RangeError("单价须为零或正数");
      amount = decimalProduct([volume, price], 0, 2);
    }
    return { volume, unitVolume, amount };
  }

  const api = { calculate };
  if (typeof window !== "undefined") window.WoodCalc = api;
  else if (typeof self !== "undefined") self.WoodCalc = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})();
