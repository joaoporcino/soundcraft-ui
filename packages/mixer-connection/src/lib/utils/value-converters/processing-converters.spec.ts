import { describe, it, expect } from 'vitest';
import * as c from './processing-converters';

describe('processing converters', () => {
  it('should reproduce the raw factory defaults of the mixer', () => {
    expect(c.thresholdDBToValue(-6)).toBe(0.875);
    expect(c.thresholdDBToValue(-45)).toBe(0.46875);
    expect(c.outputGainDBToValue(0)).toBeCloseTo(0.3333333333, 9);
    expect(c.ratioToValue(2.5)).toBe(0.4);
  });

  it('should match the ends of the time ranges of the web app', () => {
    const scales = [
      [c.GATE_ATTACK_SCALE, 1, 400],
      [c.GATE_HOLD_SCALE, 1, 2000],
      [c.GATE_RELEASE_SCALE, 5, 2000],
      [c.COMPRESSOR_ATTACK_SCALE, 1, 400],
      [c.COMPRESSOR_RELEASE_SCALE, 10, 2000],
    ] as const;
    scales.forEach(([scale, min, max]) => {
      expect(scale.toValue(min)).toBe(0);
      expect(scale.toValue(max)).toBe(1);
      expect(scale.fromValue(0)).toBe(min);
      expect(scale.fromValue(1)).toBe(max);
      expect(scale.toValue(0)).toBe(0);
      expect(scale.toValue(max * 2)).toBe(1);
    });
  });

  it('should handle the special values', () => {
    expect(c.valueToRatio(0)).toBe(Infinity);
    expect(c.ratioToValue(Infinity)).toBe(0);
    expect(c.valueToGateThresholdDB(0)).toBe(-Infinity);
    expect(c.valueToGateDepthDB(0)).toBe(-Infinity);
    expect(c.gateDepthDBToValue(-Infinity)).toBe(0);
    expect(c.thresholdDBToValue(-Infinity)).toBe(0);
  });

  it('should convert back and forth', () => {
    expect(c.valueToThresholdDB(c.thresholdDBToValue(-33))).toBe(-33);
    expect(c.valueToOutputGainDB(c.outputGainDBToValue(12))).toBe(12);
    expect(c.valueToDeesserFrequency(c.deesserFrequencyToValue(8000))).toBe(8000);
    expect(c.deesserFrequencyToValue(1)).toBe(0);
    expect(c.deesserFrequencyToValue(20000)).toBe(1);
    expect(c.valueToGeqGainDB(c.geqGainDBToValue(-3))).toBe(-3);
  });
});
