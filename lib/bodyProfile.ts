export type GarmentSizeLabel = "S" | "M" | "L" | "XL" | "XXL";
export type PostureCategory = "Ramping" | "Proporsional" | "Berisi";

export interface BodyProfileMetrics {
  tbCm: number;
  bbKg: number;
  bmi: number;
  size: GarmentSizeLabel;
  widthScale: number;
  lengthScale: number;
  postur: PostureCategory;
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function calculateBodyProfile(
  rawTbCm: number,
  rawBbKg: number
): BodyProfileMetrics {
  const tbCm = clamp(Math.round(rawTbCm || 168), 135, 210);
  const bbKg = clamp(Math.round(rawBbKg || 65), 35, 160);

  const heightM = tbCm / 100;
  const bmi = bbKg / (heightM * heightM);

  // Scale factors relative to 168cm / BMI 22.5 reference
  const lengthScale = Number(clamp(tbCm / 168, 0.86, 1.16).toFixed(2));
  const widthScale = Number(
    clamp(1 + (bmi - 22.5) * 0.024, 0.85, 1.24).toFixed(2)
  );

  // Composite sizing index combining weight & height
  const sizeIndex = (bbKg - 45) * 0.65 + (tbCm - 155) * 0.45;
  let size: GarmentSizeLabel = "M";
  if (sizeIndex < 11) {
    size = "S";
  } else if (sizeIndex < 22) {
    size = "M";
  } else if (sizeIndex < 33) {
    size = "L";
  } else if (sizeIndex < 45) {
    size = "XL";
  } else {
    size = "XXL";
  }

  let postur: PostureCategory = "Proporsional";
  if (bmi < 20.0) {
    postur = "Ramping";
  } else if (bmi > 25.0) {
    postur = "Berisi";
  }

  return {
    tbCm,
    bbKg,
    bmi: Number(bmi.toFixed(1)),
    size,
    widthScale,
    lengthScale,
    postur,
  };
}
