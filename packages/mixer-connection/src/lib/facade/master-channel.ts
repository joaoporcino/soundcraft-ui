import { map, take } from 'rxjs';

import { MixerConnection } from '../mixer-connection';
import { MixerStore } from '../state/mixer-store';
import {
  select,
  selectBoolean,
  selectPan,
  selectRawValue,
  selectSolo,
} from '../state/state-selectors';
import { ChannelType } from '../types';
import { clamp, getLinkedChannelNumber, roundToThreeDecimals } from '../utils';
import { Channel } from './channel';
import { constructMasterChannelId } from './channel-id';
import { PannableChannel } from './interfaces';
import { AutomixGroupId } from './automix-controller';
import {
  linearMappingRangeToValue,
  linearMappingValueToRange,
} from '../utils/value-converters/value-converters';
import { ChannelEq } from './eq/channel-eq';
import { Compressor } from './processing/compressor';
import { Deesser } from './processing/deesser';
import { Digitech } from './processing/digitech';
import { Gate } from './processing/gate';
import { GraphicEq } from './processing/graphic-eq';
import { assertChannelType } from './processing/processor';

/**
 * Represents a channel on the master bus
 */
export class MasterChannel extends Channel implements PannableChannel {
  protected override fullChannelId = constructMasterChannelId(this.channelType, this.channel);
  override faderLevelCommand = 'mix';

  /** SOLO state of the channel */
  readonly solo$ = this.store.state$.pipe(select(selectSolo(this.channelType, this.channel)));

  /** PAN value of the channel (between `0` and `1`) */
  readonly pan$ = this.store.state$.pipe(
    select(selectPan(this.channelType, this.channel, this.busType, this.bus)),
  );

  /** Assigned automix group (`a`, `b`, `none`) */
  readonly automixGroup$ = this.store.state$.pipe(
    selectRawValue<number>(`${this.fullChannelId}.amixgroup`),
    map((groupId): AutomixGroupId | 'none' => {
      switch (groupId) {
        case 0:
          return 'a';
        case 1:
          return 'b';
        default:
          return 'none';
      }
    }),
  );

  /** Automix weight (linear) for this channel (between `0` and `1`) */
  readonly automixWeight$ = this.store.state$.pipe(
    selectRawValue<number>(`${this.fullChannelId}.amix`),
  );

  /** Automix weight (dB) for this channel (between `-12` and `12` dB) */
  readonly automixWeightDB$ = this.automixWeight$.pipe(
    map(v => linearMappingValueToRange(v, -12, 12)),
  );

  /** Multitrack selection state for the channel */
  readonly multiTrackSelected$ = this.store.state$.pipe(
    selectBoolean(`${this.fullChannelId}.mtkrec`),
  );

  private channelEq?: ChannelEq;
  private channelGate?: Gate;
  private channelCompressor?: Compressor;
  private channelDeesser?: Deesser;
  private channelDigitech?: Digitech;
  private channelGraphicEq?: GraphicEq;

  /** Phase invert state of the channel. Only input, line and AUX channels. */
  get invert$() {
    this.assertInvertChannelType();
    return this.store.state$.pipe(selectBoolean(`${this.fullChannelId}.invert`));
  }

  /** Gate of the channel (input, line, player, FX, sub group and AUX channels) */
  get gate(): Gate {
    this.channelGate ??= new Gate(
      this.conn,
      this.store,
      this.channelType,
      this.fullChannelId,
      () => this.linkedChannelIds,
    );
    return this.channelGate;
  }

  /** Compressor of the channel (input, line, player, FX, sub group and AUX channels) */
  get compressor(): Compressor {
    this.channelCompressor ??= new Compressor(
      this.conn,
      this.store,
      this.channelType,
      this.fullChannelId,
      () => this.linkedChannelIds,
    );
    return this.channelCompressor;
  }

  /** De-esser of the channel (input channels only) */
  get deesser(): Deesser {
    this.channelDeesser ??= new Deesser(
      this.conn,
      this.store,
      this.channelType,
      this.fullChannelId,
      () => this.linkedChannelIds,
    );
    return this.channelDeesser;
  }

  /** DigiTech amp simulation (input channels 1 and 2 only) */
  get digitech(): Digitech {
    this.channelDigitech ??= new Digitech(
      this.conn,
      this.store,
      this.channelType,
      this.channel,
      this.fullChannelId,
      () => this.linkedChannelIds,
    );
    return this.channelDigitech;
  }

  /** Graphic EQ of the channel (AUX channels only, other channels have `eq`) */
  get graphicEq(): GraphicEq {
    this.channelGraphicEq ??= new GraphicEq(
      this.conn,
      this.store,
      this.channelType,
      this.fullChannelId,
      () => this.linkedChannelIds,
    );
    return this.channelGraphicEq;
  }

  /**
   * Parametric EQ of the channel (4 bands, high-pass and low-pass filter).
   * Only available for input, line, player, FX and sub group channels, other channels throw an error.
   */
  get eq(): ChannelEq {
    if (!this.channelEq) {
      this.channelEq = new ChannelEq(
        this.conn,
        this.store,
        this.channelType,
        this.fullChannelId,
        () => this.linkedChannelIds,
      );
    }
    return this.channelEq;
  }

  constructor(conn: MixerConnection, store: MixerStore, channelType: ChannelType, channel: number) {
    super(conn, store, channelType, channel);
    this.linkedChannelIds = [this.fullChannelId];

    // create list of channel IDs that are linked with this channel
    this.stereoIndex$
      .pipe(
        map(index => {
          const linkedChannelNumber = getLinkedChannelNumber(channel, index);
          if (linkedChannelNumber !== undefined) {
            return [
              this.fullChannelId,
              constructMasterChannelId(this.channelType, linkedChannelNumber),
            ];
          } else {
            return [this.fullChannelId];
          }
        }),
      )
      .subscribe(c => (this.linkedChannelIds = c));
  }

  /**
   * Set PAN value of the channel
   * @param value value between `0` and `1`
   */
  setPan(value: number) {
    value = clamp(value, 0, 1);
    value = roundToThreeDecimals(value);
    this.conn.setd(`${this.fullChannelId}.pan`, value);
  }

  /**
   * Relatively change PAN value of the channel
   * @param offset offset to change (final values are between `0` and `1`)
   */
  changePan(offset: number) {
    this.pan$.pipe(take(1)).subscribe(v => this.setPan(v + offset));
  }

  /**
   * Set SOLO state for the channel
   * @param value SOLO state
   */
  setSolo(value: boolean) {
    this.linkedChannelIds.forEach(cid => {
      this.conn.setdBool(`${cid}.solo`, value);
    });
  }

  /** Enable SOLO for the channel */
  solo() {
    this.setSolo(true);
  }

  /** Disable SOLO for the channel */
  unsolo() {
    this.setSolo(false);
  }

  /** Toggle SOLO state for the channel */
  toggleSolo() {
    this.solo$.pipe(take(1)).subscribe(solo => this.setSolo(!solo));
  }

  private assertInvertChannelType() {
    assertChannelType(this.channelType, ['i', 'l', 'a'], 'Phase invert');
  }

  /**
   * Set the phase invert state (input, line and AUX channels).
   * Phase is a property of a single signal, so a stereo-linked partner is not changed.
   * @param value `true` inverts the phase
   */
  setInvert(value: boolean) {
    this.assertInvertChannelType();
    this.conn.setdBool(`${this.fullChannelId}.invert`, value);
  }

  /** Toggle the phase invert state */
  toggleInvert() {
    this.invert$.pipe(take(1)).subscribe(invert => this.setInvert(!invert));
  }

  private multiTrackAssertChannelType() {
    if (this.channelType !== 'i' && this.channelType !== 'l') {
      throw new Error('Multitrack recording can only be used with input and line channels');
    }
  }

  private multiTrackSetSelection(value: boolean) {
    this.multiTrackAssertChannelType();

    this.conn.setdBool(`${this.fullChannelId}.mtkrec`, value);
  }

  /** Select this channel for multitrack recording */
  multiTrackSelect() {
    this.multiTrackSetSelection(true);
  }

  /** Remove this channel from multitrack recording */
  multiTrackUnselect() {
    this.multiTrackSetSelection(false);
  }

  /** Toggle multitrack recording for this channel */
  multiTrackToggle() {
    this.multiTrackAssertChannelType();
    this.multiTrackSelected$
      .pipe(take(1))
      .subscribe(selected => this.multiTrackSetSelection(!selected));
  }

  /** Assign this channel to an automix group. This also includes stereo-linked channels.
   * @param group `a` or `b` for automix groups. `none` to remove from all groups.
   */
  automixAssignGroup(group: AutomixGroupId | 'none') {
    if (this.channelType !== 'i') {
      throw new Error('Automix can only be used with input channels');
    }

    let groupValue = -1;
    switch (group) {
      case 'a':
        groupValue = 0;
        break;
      case 'b':
        groupValue = 1;
        break;
      case 'none':
        groupValue = -1;
        break;
    }

    this.linkedChannelIds.forEach(cid => {
      this.conn.setd(`${cid}.amixgroup`, groupValue);
    });
  }

  /** Remove this channel from the automix group */
  automixRemove() {
    this.automixAssignGroup('none');
  }

  /**
   * Set automix weight (linear) for the channel
   * @param value value between `0` and `1`
   */
  automixSetWeight(value: number) {
    value = clamp(value, 0, 1);

    this.linkedChannelIds.forEach(cid => {
      this.conn.setd(`${cid}.amix`, value);
    });
  }

  /**
   * Set automix weight (dB) for the channel
   * @param value value between `-12` and `12`
   */
  automixSetWeightDB(dbValue: number) {
    this.automixSetWeight(linearMappingRangeToValue(dbValue, -12, 12));
  }

  /**
   * Change the automix weight relatively by adding a given value
   * @param offsetDB value (dB) to add to the current value
   */
  automixChangeWeightDB(offsetDB: number) {
    this.automixWeightDB$.pipe(take(1)).subscribe(v => this.automixSetWeightDB(v + offsetDB));
  }
}
