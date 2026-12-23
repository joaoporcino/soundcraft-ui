import { map } from 'rxjs';

import { MixerConnection } from '../../mixer-connection';
import { MixerStore } from '../../state/mixer-store';
import { ChannelType } from '../../types';
import {
  GATE_ATTACK_SCALE,
  GATE_DEPTH_MIN_DB,
  GATE_HOLD_SCALE,
  GATE_RELEASE_SCALE,
  THRESHOLD_MIN_DB,
  gateDepthDBToValue,
  thresholdDBToValue,
  valueToGateDepthDB,
  valueToGateThresholdDB,
} from '../../utils/value-converters/processing-converters';
import { Processor, assertChannelType } from './processor';

/**
 * Gate of a channel on the master bus.
 * Available for input, line, player, FX, sub group and AUX channels.
 * The web app of the Ui12 and Ui16 only offers the threshold.
 */
export class Gate extends Processor {
  /** BYPASS state of the gate (`true` if the gate is switched off) */
  readonly bypass$ = this.selectFlag('bypass');

  /** Linear threshold (between `0` and `1`) */
  readonly threshold$ = this.selectValue('thresh');
  /** Threshold in dB (`-Infinity`, or up to `6`) */
  readonly thresholdDB$ = this.threshold$.pipe(map(v => valueToGateThresholdDB(v)));

  /** Linear attack time (between `0` and `1`) */
  readonly attack$ = this.selectValue('attack');
  /** Attack time in ms (between `1` and `400`) */
  readonly attackMs$ = this.attack$.pipe(map(v => GATE_ATTACK_SCALE.fromValue(v)));

  /** Linear hold time (between `0` and `1`) */
  readonly hold$ = this.selectValue('hold');
  /** Hold time in ms (between `1` and `2000`) */
  readonly holdMs$ = this.hold$.pipe(map(v => GATE_HOLD_SCALE.fromValue(v)));

  /** Linear release time (between `0` and `1`) */
  readonly release$ = this.selectValue('release');
  /** Release time in ms (between `5` and `2000`) */
  readonly releaseMs$ = this.release$.pipe(map(v => GATE_RELEASE_SCALE.fromValue(v)));

  /** Linear depth (between `0` and `1`) */
  readonly depth$ = this.selectValue('depth');
  /** Depth in dB (`-Infinity`, or up to `0`) */
  readonly depthDB$ = this.depth$.pipe(map(v => valueToGateDepthDB(v)));

  constructor(
    conn: MixerConnection,
    store: MixerStore,
    channelType: ChannelType,
    channelId: string,
    linkedChannelIds: () => string[],
  ) {
    assertChannelType(channelType, ['i', 'l', 'p', 'f', 's', 'a'], 'Gate');
    super(conn, store, channelId, linkedChannelIds, 'gate');
  }

  /** @param value BYPASS state (`true` switches the gate off) */
  setBypass(value: boolean) {
    this.setFlag('bypass', value);
  }

  /** Enable BYPASS (switch the gate off) */
  bypass() {
    this.setBypass(true);
  }

  /** Disable BYPASS (switch the gate on) */
  unbypass() {
    this.setBypass(false);
  }

  /** Toggle BYPASS state */
  toggleBypass() {
    this.changeValue(this.bypass$, v => this.setBypass(!v));
  }

  /** @param value linear value between `0` and `1` */
  setThreshold(value: number) {
    this.setValue('thresh', value);
  }

  /** @param dbValue between `-90` and `6`, `-Infinity` for the lowest value */
  setThresholdDB(dbValue: number) {
    this.setThreshold(thresholdDBToValue(dbValue));
  }

  /** @param offsetDB value (dB) to add to the current threshold */
  changeThresholdDB(offsetDB: number) {
    this.changeValue(this.thresholdDB$, v =>
      this.setThresholdDB(Math.max(v, THRESHOLD_MIN_DB) + offsetDB),
    );
  }

  /** @param value linear value between `0` and `1` */
  setAttack(value: number) {
    this.setValue('attack', value);
  }

  /** @param ms between `1` and `400` */
  setAttackMs(ms: number) {
    this.setAttack(GATE_ATTACK_SCALE.toValue(ms));
  }

  /** @param offsetMs value (ms) to add to the current attack time */
  changeAttackMs(offsetMs: number) {
    this.changeValue(this.attackMs$, v => this.setAttackMs(v + offsetMs));
  }

  /** @param value linear value between `0` and `1` */
  setHold(value: number) {
    this.setValue('hold', value);
  }

  /** @param ms between `1` and `2000` */
  setHoldMs(ms: number) {
    this.setHold(GATE_HOLD_SCALE.toValue(ms));
  }

  /** @param offsetMs value (ms) to add to the current hold time */
  changeHoldMs(offsetMs: number) {
    this.changeValue(this.holdMs$, v => this.setHoldMs(v + offsetMs));
  }

  /** @param value linear value between `0` and `1` */
  setRelease(value: number) {
    this.setValue('release', value);
  }

  /** @param ms between `5` and `2000` */
  setReleaseMs(ms: number) {
    this.setRelease(GATE_RELEASE_SCALE.toValue(ms));
  }

  /** @param offsetMs value (ms) to add to the current release time */
  changeReleaseMs(offsetMs: number) {
    this.changeValue(this.releaseMs$, v => this.setReleaseMs(v + offsetMs));
  }

  /** @param value linear value between `0` and `1` */
  setDepth(value: number) {
    this.setValue('depth', value);
  }

  /** @param dbValue between `-60` and `0`, `-Infinity` for the lowest value */
  setDepthDB(dbValue: number) {
    this.setDepth(gateDepthDBToValue(dbValue));
  }

  /** @param offsetDB value (dB) to add to the current depth */
  changeDepthDB(offsetDB: number) {
    this.changeValue(this.depthDB$, v =>
      this.setDepthDB(Math.max(v, GATE_DEPTH_MIN_DB) + offsetDB),
    );
  }
}
