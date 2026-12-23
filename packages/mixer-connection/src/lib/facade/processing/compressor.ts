import { map, take } from 'rxjs';

import { MixerConnection } from '../../mixer-connection';
import { MixerStore } from '../../state/mixer-store';
import { selectBoolean } from '../../state/state-selectors';
import { ChannelType } from '../../types';
import {
  COMPRESSOR_ATTACK_SCALE,
  COMPRESSOR_RELEASE_SCALE,
  outputGainDBToValue,
  ratioToValue,
  thresholdDBToValue,
  valueToOutputGainDB,
  valueToRatio,
  valueToThresholdDB,
} from '../../utils/value-converters/processing-converters';
import { Processor, assertChannelType } from './processor';

/**
 * Parameters of a compressor, shared by channels and the two sides of the master
 */
export abstract class CompressorParams extends Processor {
  /** Linear threshold (between `0` and `1`) */
  readonly threshold$ = this.selectValue('threshold');
  /** Threshold in dB (between `-90` and `6`) */
  readonly thresholdDB$ = this.threshold$.pipe(map(v => valueToThresholdDB(v)));

  /** Linear ratio value (between `0` and `1`, `1` is `1:1`, `0` is `Infinity:1`) */
  readonly ratio$ = this.selectValue('ratio');
  /** Compression ratio as `n` in `n:1` (between `1` and `Infinity`) */
  readonly ratioToOne$ = this.ratio$.pipe(map(v => valueToRatio(v)));

  /** Linear attack time (between `0` and `1`) */
  readonly attack$ = this.selectValue('attack');
  /** Attack time in ms (between `1` and `400`) */
  readonly attackMs$ = this.attack$.pipe(map(v => COMPRESSOR_ATTACK_SCALE.fromValue(v)));

  /** Linear release time (between `0` and `1`) */
  readonly release$ = this.selectValue('release');
  /** Release time in ms (between `10` and `2000`) */
  readonly releaseMs$ = this.release$.pipe(map(v => COMPRESSOR_RELEASE_SCALE.fromValue(v)));

  /** Linear output (makeup) gain (between `0` and `1`) */
  readonly outputGain$ = this.selectValue('outgain');
  /** Output (makeup) gain in dB (between `-24` and `48`) */
  readonly outputGainDB$ = this.outputGain$.pipe(map(v => valueToOutputGainDB(v)));

  /** `true` for soft knee, `false` for hard knee */
  readonly softKnee$ = this.selectFlag('softknee');

  /** @param value linear value between `0` and `1` */
  setThreshold(value: number) {
    this.setValue('threshold', value);
  }

  /** @param dbValue between `-90` and `6` */
  setThresholdDB(dbValue: number) {
    this.setThreshold(thresholdDBToValue(dbValue));
  }

  /** @param offsetDB value (dB) to add to the current threshold */
  changeThresholdDB(offsetDB: number) {
    this.changeValue(this.thresholdDB$, v => this.setThresholdDB(v + offsetDB));
  }

  /** @param value linear value between `0` and `1` (`1` is `1:1`) */
  setRatio(value: number) {
    this.setValue('ratio', value);
  }

  /** @param ratio `n` in `n:1`, at least `1`, `Infinity` for a limiter */
  setRatioToOne(ratio: number) {
    this.setRatio(ratioToValue(ratio));
  }

  /** @param offset value to add to `n` in `n:1` (positive compresses more) */
  changeRatioToOne(offset: number) {
    this.changeValue(this.ratioToOne$, v => this.setRatioToOne(v + offset));
  }

  /** @param value linear value between `0` and `1` */
  setAttack(value: number) {
    this.setValue('attack', value);
  }

  /** @param ms between `1` and `400` */
  setAttackMs(ms: number) {
    this.setAttack(COMPRESSOR_ATTACK_SCALE.toValue(ms));
  }

  /** @param offsetMs value (ms) to add to the current attack time */
  changeAttackMs(offsetMs: number) {
    this.changeValue(this.attackMs$, v => this.setAttackMs(v + offsetMs));
  }

  /** @param value linear value between `0` and `1` */
  setRelease(value: number) {
    this.setValue('release', value);
  }

  /** @param ms between `10` and `2000` */
  setReleaseMs(ms: number) {
    this.setRelease(COMPRESSOR_RELEASE_SCALE.toValue(ms));
  }

  /** @param offsetMs value (ms) to add to the current release time */
  changeReleaseMs(offsetMs: number) {
    this.changeValue(this.releaseMs$, v => this.setReleaseMs(v + offsetMs));
  }

  /** @param value linear value between `0` and `1` */
  setOutputGain(value: number) {
    this.setValue('outgain', value);
  }

  /** @param dbValue between `-24` and `48` */
  setOutputGainDB(dbValue: number) {
    this.setOutputGain(outputGainDBToValue(dbValue));
  }

  /** @param offsetDB value (dB) to add to the current output gain */
  changeOutputGainDB(offsetDB: number) {
    this.changeValue(this.outputGainDB$, v => this.setOutputGainDB(v + offsetDB));
  }

  /** @param value `true` for soft knee, `false` for hard knee */
  setSoftKnee(value: boolean) {
    this.setFlag('softknee', value);
  }

  /** Toggle between soft and hard knee */
  toggleSoftKnee() {
    this.changeValue(this.softKnee$, v => this.setSoftKnee(!v));
  }
}

/**
 * Compressor of a channel on the master bus.
 * Available for input, line, player, FX, sub group and AUX channels.
 */
export class Compressor extends CompressorParams {
  /** BYPASS state of the compressor (`true` if the compressor is switched off) */
  readonly bypass$ = this.selectFlag('bypass');

  private autoGainState$ = this.selectFlag('autogain');

  constructor(
    conn: MixerConnection,
    store: MixerStore,
    private channelType: ChannelType,
    channelId: string,
    linkedChannelIds: () => string[],
  ) {
    assertChannelType(channelType, ['i', 'l', 'p', 'f', 's', 'a'], 'Compressor');
    super(conn, store, channelId, linkedChannelIds, 'dyn');
  }

  /** @param value BYPASS state (`true` switches the compressor off) */
  setBypass(value: boolean) {
    this.setFlag('bypass', value);
  }

  /** Enable BYPASS (switch the compressor off) */
  bypass() {
    this.setBypass(true);
  }

  /** Disable BYPASS (switch the compressor on) */
  unbypass() {
    this.setBypass(false);
  }

  /** Toggle BYPASS state */
  toggleBypass() {
    this.changeValue(this.bypass$, v => this.setBypass(!v));
  }

  /** Auto gain state. Only player channels, Ui24R only. */
  get autoGain$() {
    this.assertPlayer();
    return this.autoGainState$;
  }

  /** @param value auto gain state. Only player channels, Ui24R only. */
  setAutoGain(value: boolean) {
    this.assertPlayer();
    this.setFlag('autogain', value);
  }

  private assertPlayer() {
    assertChannelType(this.channelType, ['p'], 'Auto gain');
  }
}

/**
 * One side of the master compressor (`m.dyn.l` or `m.dyn.r`).
 * While both sides are linked, every write goes to both of them.
 */
export class MasterCompressorSide extends CompressorParams {
  constructor(
    conn: MixerConnection,
    store: MixerStore,
    private side: 'l' | 'r',
    private isLinked: () => boolean,
  ) {
    super(conn, store, 'm', () => ['m'], `dyn.${side}`);
  }

  protected override writePaths(param: string): string[] {
    const other = this.side === 'l' ? 'r' : 'l';
    const sides = this.isLinked() ? [this.side, other] : [this.side];
    return sides.map(side => `m.dyn.${side}.${param}`);
  }
}

/**
 * Compressor of the master bus with a left and a right side
 */
export class MasterCompressor {
  private linked = false;

  /** BYPASS state of the master compressor */
  readonly bypass$ = this.store.state$.pipe(selectBoolean('m.dyn.bypass'));

  /** `true` if both sides are linked */
  readonly linked$ = this.store.state$.pipe(selectBoolean('m.dyn.linked'));

  /** Left side */
  readonly left = new MasterCompressorSide(this.conn, this.store, 'l', () => this.linked);
  /** Right side */
  readonly right = new MasterCompressorSide(this.conn, this.store, 'r', () => this.linked);

  constructor(
    private conn: MixerConnection,
    private store: MixerStore,
  ) {
    this.linked$.subscribe(linked => (this.linked = linked));
  }

  /** @param value BYPASS state (`true` switches the compressor off) */
  setBypass(value: boolean) {
    this.conn.setdBool('m.dyn.bypass', value);
  }

  /** Enable BYPASS (switch the compressor off) */
  bypass() {
    this.setBypass(true);
  }

  /** Disable BYPASS (switch the compressor on) */
  unbypass() {
    this.setBypass(false);
  }

  /** Toggle BYPASS state */
  toggleBypass() {
    this.bypass$.pipe(take(1)).subscribe(v => this.setBypass(!v));
  }

  /**
   * Link or unlink both sides. This only sets the link switch:
   * other than the web app, it does not copy the settings of one side to the other.
   */
  setLinked(value: boolean) {
    this.conn.setdBool('m.dyn.linked', value);
  }
}
