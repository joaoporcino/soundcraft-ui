import { clamp } from '../../utils';
import { linearMappingRangeToValue, linearMappingValueToRange } from './value-converters';

/*
 * Conversions for gate, compressor, de-esser, DigiTech and graphic EQ.
 * The curves are the ones the mixer's web app uses (`mixer.html` of the official Ui24R demo:
 * https://www.soundcraft.com/ui24-software-demo/mixer.html).
 * The function name of the web app is noted on every conversion.
 * They have not been verified against the audio behavior of a physical mixer.
 */

/** The mixer stores raw values with 10 decimals */
function roundToTenDecimals(value: number): number {
  return Math.round(value * 1e10) / 1e10;
}

function round(value: number, decimals: number): number {
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** Time scales: `ms = min * factor ^ (1 - (1 - value)^2)` */
function timeScale(min: number, factor: number) {
  return {
    min,
    max: min * factor,
    toValue(ms: number): number {
      const exponent = Math.log(clamp(ms, min, min * factor) / min) / Math.log(factor);
      return roundToTenDecimals(1 - Math.sqrt(Math.max(1 - exponent, 0)));
    },
    fromValue(value: number): number {
      const v = clamp(value, 0, 1);
      return round(min * Math.pow(factor, 1 - (1 - v) * (1 - v)), 1);
    },
  };
}

/** Gate attack, 1..400 ms (`VtoGATE_ATTACK`) */
export const GATE_ATTACK_SCALE = timeScale(1, 400);
/** Gate hold, 1..2000 ms (`VtoGATE_HOLD`) */
export const GATE_HOLD_SCALE = timeScale(1, 2000);
/** Gate release, 5..2000 ms (`VtoGATE_RELEASE`) */
export const GATE_RELEASE_SCALE = timeScale(5, 400);
/** Compressor attack, 1..400 ms (`VtoATTACK`) */
export const COMPRESSOR_ATTACK_SCALE = timeScale(1, 400);
/** Compressor release, 10..2000 ms (`VtoREL`) */
export const COMPRESSOR_RELEASE_SCALE = timeScale(10, 200);

/** Lowest and highest threshold of gate, compressor and de-esser (dB) */
export const THRESHOLD_MIN_DB = -90;
export const THRESHOLD_MAX_DB = 6;
/** Lowest gate depth (dB), raw value `0` stands for `-Infinity` */
export const GATE_DEPTH_MIN_DB = -60;
/** Range of the compressor output (makeup) gain (dB) */
export const OUTPUT_GAIN_MIN_DB = -24;
export const OUTPUT_GAIN_MAX_DB = 48;
/** Range of the de-esser frequency (Hz) */
export const DEESSER_FREQUENCY_MIN = 2000;
export const DEESSER_FREQUENCY_MAX = 15000;
/** Gain range of the graphic EQ (dB, plus and minus) */
export const GEQ_GAIN_DB = 15;

/** Threshold in dB to linear value (`VtoTHRESH`, `VtoGATE_THRESH`). `-Infinity` is `0`. */
export function thresholdDBToValue(dbValue: number): number {
  return roundToTenDecimals(linearMappingRangeToValue(dbValue, THRESHOLD_MIN_DB, THRESHOLD_MAX_DB));
}

/** Linear value to threshold in dB (`-90..6`) */
export function valueToThresholdDB(value: number): number {
  return linearMappingValueToRange(value, THRESHOLD_MIN_DB, THRESHOLD_MAX_DB) + 0; // no -0
}

/** Linear value to gate threshold in dB. The web app shows `-Infinity` for the lowest value. */
export function valueToGateThresholdDB(value: number): number {
  const db = valueToThresholdDB(value);
  return db <= THRESHOLD_MIN_DB ? -Infinity : db;
}

/** Gate depth in dB (`-60..0`, `-Infinity`) to linear value (`VtoGATE_DEPTH`) */
export function gateDepthDBToValue(dbValue: number): number {
  return roundToTenDecimals(linearMappingRangeToValue(dbValue, GATE_DEPTH_MIN_DB, 0));
}

/** Linear value to gate depth in dB. The web app shows `-Infinity` for the lowest value. */
export function valueToGateDepthDB(value: number): number {
  const db = linearMappingValueToRange(value, GATE_DEPTH_MIN_DB, 0);
  return db <= GATE_DEPTH_MIN_DB ? -Infinity : db;
}

/**
 * Compression ratio (`n` in `n:1`) to linear value (`VtoRATIO`, `value = 1 / n`).
 * `1` is no compression, `Infinity` is value `0`.
 */
export function ratioToValue(ratio: number): number {
  return roundToTenDecimals(1 / Math.max(ratio, 1));
}

/** Linear value to compression ratio (`n` in `n:1`), value `0` is `Infinity` */
export function valueToRatio(value: number): number {
  const v = clamp(value, 0, 1);
  return v === 0 ? Infinity : round(1 / v, 2);
}

/** Compressor output gain in dB (`-24..48`) to linear value (`VtoDYNOUTGAIN`) */
export function outputGainDBToValue(dbValue: number): number {
  return roundToTenDecimals(
    linearMappingRangeToValue(dbValue, OUTPUT_GAIN_MIN_DB, OUTPUT_GAIN_MAX_DB),
  );
}

/** Linear value to compressor output gain in dB */
export function valueToOutputGainDB(value: number): number {
  return linearMappingValueToRange(value, OUTPUT_GAIN_MIN_DB, OUTPUT_GAIN_MAX_DB) + 0; // no -0
}

/** De-esser frequency in Hz (`2000..15000`) to linear value (`DeesserVtoFREQ`) */
export function deesserFrequencyToValue(hz: number): number {
  const value = clamp(hz, DEESSER_FREQUENCY_MIN, DEESSER_FREQUENCY_MAX);
  return roundToTenDecimals(
    Math.log(value / DEESSER_FREQUENCY_MIN) /
      Math.log(DEESSER_FREQUENCY_MAX / DEESSER_FREQUENCY_MIN),
  );
}

/** Linear value to de-esser frequency in Hz, rounded to whole Hz */
export function valueToDeesserFrequency(value: number): number {
  return Math.round(
    DEESSER_FREQUENCY_MIN *
      Math.pow(DEESSER_FREQUENCY_MAX / DEESSER_FREQUENCY_MIN, clamp(value, 0, 1)),
  );
}

/** Graphic EQ gain in dB (`-15..15`) to linear value (`VtoEQGAIN15`) */
export function geqGainDBToValue(dbValue: number): number {
  return roundToTenDecimals(linearMappingRangeToValue(dbValue, -GEQ_GAIN_DB, GEQ_GAIN_DB));
}

/** Linear value to graphic EQ gain in dB */
export function valueToGeqGainDB(value: number): number {
  return linearMappingValueToRange(value, -GEQ_GAIN_DB, GEQ_GAIN_DB) + 0; // no -0
}
