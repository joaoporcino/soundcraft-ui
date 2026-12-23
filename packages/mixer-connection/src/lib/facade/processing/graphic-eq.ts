import { map, take } from 'rxjs';

import { MixerConnection } from '../../mixer-connection';
import { MixerStore } from '../../state/mixer-store';
import { selectBoolean, selectRawValue } from '../../state/state-selectors';
import { ChannelType } from '../../types';
import { clamp } from '../../utils';
import {
  geqGainDBToValue,
  valueToGeqGainDB,
} from '../../utils/value-converters/processing-converters';
import { assertChannelType } from './processor';

/** Number of bands of the graphic EQ (`eq.peak.0` .. `eq.peak.30`) */
export const GEQ_BAND_COUNT = 31;

/** Parameter of a graphic EQ: a band or one of the filters */
type GeqParam = { band: number } | 'hpf' | 'lpf';

/** State paths of a graphic EQ parameter: the first one is read, all of them are written */
type GeqPaths = (param: GeqParam) => string[];

function selectParam(store: MixerStore, paths: GeqPaths, param: GeqParam) {
  return store.state$.pipe(selectRawValue<number>(paths(param)[0]));
}

function writeParam(conn: MixerConnection, paths: GeqPaths, param: GeqParam, value: number) {
  const clamped = clamp(value, 0, 1);
  paths(param).forEach(path => conn.setd(path, clamped));
}

/**
 * One band of a graphic EQ
 */
export class GraphicEqBand {
  /** Linear gain (between `0` and `1`, `0.5` is 0 dB) */
  readonly gain$ = selectParam(this.store, this.paths, { band: this.band });
  /** Gain in dB (between `-15` and `15`) */
  readonly gainDB$ = this.gain$.pipe(map(v => valueToGeqGainDB(v)));

  constructor(
    private conn: MixerConnection,
    private store: MixerStore,
    private paths: GeqPaths,
    readonly band: number,
  ) {}

  /** @param value linear value between `0` and `1` (`0.5` is 0 dB) */
  setGain(value: number) {
    writeParam(this.conn, this.paths, { band: this.band }, value);
  }

  /** @param dbValue between `-15` and `15` */
  setGainDB(dbValue: number) {
    this.setGain(geqGainDBToValue(dbValue));
  }

  /** @param offsetDB value (dB) to add to the current gain */
  changeGainDB(offsetDB: number) {
    this.gainDB$.pipe(take(1)).subscribe(v => this.setGainDB(v + offsetDB));
  }
}

/**
 * Bands and filters of one graphic EQ curve
 */
export class GraphicEqCurve {
  private bands: GraphicEqBand[] = [];

  /**
   * Linear position of the high-pass filter (`0` is off). Ui24R only.
   * The frequency scale is not confirmed, so there is no setter in Hz.
   */
  readonly highPass$ = selectParam(this.store, this.paths, 'hpf');
  /** Linear position of the low-pass filter (`1` is off). Ui24R only, see `highPass$`. */
  readonly lowPass$ = selectParam(this.store, this.paths, 'lpf');

  constructor(
    protected conn: MixerConnection,
    protected store: MixerStore,
    private paths: GeqPaths,
  ) {}

  /** @param band band number, between `1` and `31` */
  band(band: number): GraphicEqBand {
    if (!Number.isInteger(band) || band < 1 || band > GEQ_BAND_COUNT) {
      throw new Error(`Graphic EQ band must be between 1 and ${GEQ_BAND_COUNT}.`);
    }
    this.bands[band] ??= new GraphicEqBand(this.conn, this.store, this.paths, band);
    return this.bands[band];
  }

  /** @param value linear value between `0` and `1` */
  setHighPass(value: number) {
    writeParam(this.conn, this.paths, 'hpf', value);
  }

  /** @param value linear value between `0` and `1` */
  setLowPass(value: number) {
    writeParam(this.conn, this.paths, 'lpf', value);
  }
}

/**
 * Graphic EQ of an AUX output channel
 */
export class GraphicEq extends GraphicEqCurve {
  /** BYPASS state of the EQ (`true` if the EQ is switched off) */
  readonly bypass$ = this.store.state$.pipe(selectBoolean(`${this.channelId}.eq.bypass`));

  constructor(
    conn: MixerConnection,
    store: MixerStore,
    channelType: ChannelType,
    private channelId: string,
    private linkedChannelIds: () => string[],
  ) {
    assertChannelType(channelType, ['a'], 'Graphic EQ');
    super(conn, store, param =>
      // the own channel comes first because its value is read
      [channelId, ...linkedChannelIds().filter(cid => cid !== channelId)].map(cid =>
        typeof param === 'string' ? `${cid}.eq.${param}` : `${cid}.eq.peak.${param.band - 1}`,
      ),
    );
  }

  /** @param value BYPASS state (`true` switches the EQ off) */
  setBypass(value: boolean) {
    this.linkedChannelIds().forEach(cid => this.conn.setdBool(`${cid}.eq.bypass`, value));
  }

  /** Enable BYPASS (switch the EQ off) */
  bypass() {
    this.setBypass(true);
  }

  /** Disable BYPASS (switch the EQ on) */
  unbypass() {
    this.setBypass(false);
  }

  /** Toggle BYPASS state */
  toggleBypass() {
    this.bypass$.pipe(take(1)).subscribe(v => this.setBypass(!v));
  }
}

/**
 * Graphic EQ of the master bus with a left and a right curve.
 * While both sides are linked, every write goes to both of them.
 */
export class MasterGraphicEq {
  private linked = false;

  /** BYPASS state of the master EQ */
  readonly bypass$ = this.store.state$.pipe(selectBoolean('m.eq.bypass'));

  /** `true` if both sides are linked */
  readonly linked$ = this.store.state$.pipe(selectBoolean('m.eq.linked'));

  /** Left curve */
  readonly left = this.createCurve('l', 'r');
  /** Right curve */
  readonly right = this.createCurve('r', 'l');

  constructor(
    private conn: MixerConnection,
    private store: MixerStore,
  ) {
    this.linked$.subscribe(linked => (this.linked = linked));
  }

  /** @param value BYPASS state (`true` switches the EQ off) */
  setBypass(value: boolean) {
    this.conn.setdBool('m.eq.bypass', value);
  }

  /** Enable BYPASS (switch the EQ off) */
  bypass() {
    this.setBypass(true);
  }

  /** Disable BYPASS (switch the EQ on) */
  unbypass() {
    this.setBypass(false);
  }

  /** Toggle BYPASS state */
  toggleBypass() {
    this.bypass$.pipe(take(1)).subscribe(v => this.setBypass(!v));
  }

  /**
   * Link or unlink both sides. This only sets the link switch,
   * it does not copy the settings of one side to the other.
   */
  setLinked(value: boolean) {
    this.conn.setdBool('m.eq.linked', value);
  }

  private createCurve(side: 'l' | 'r', other: 'l' | 'r') {
    return new GraphicEqCurve(this.conn, this.store, param =>
      (this.linked ? [side, other] : [side]).map(s =>
        typeof param === 'string' ? `m.eq.${param}.${s}` : `m.eq.peak.${s}.${param.band - 1}`,
      ),
    );
  }
}
