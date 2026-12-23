import { describe, it, expect, beforeEach } from 'vitest';
import { firstValueFrom, Observable } from 'rxjs';
import { SoundcraftUI } from '../../soundcraft-ui';
import { collectMessages } from '../../test.utils';

describe('Channel processing', () => {
  let conn: SoundcraftUI;

  beforeEach(() => {
    conn = new SoundcraftUI('0.0.0.0');
  });

  const read = <T>(source$: Observable<T>) => firstValueFrom(source$);
  const receive = (path: string, value: number) => conn.conn.sendMessage(`SETD^${path}^${value}`);

  /** all channel types with gate and compressor, with their state ID */
  const channels = () =>
    [
      ['i.2', conn.master.input(3)],
      ['l.0', conn.master.line(1)],
      ['p.1', conn.master.player(2)],
      ['f.0', conn.master.fx(1)],
      ['s.3', conn.master.sub(4)],
      ['a.4', conn.master.aux(5)],
    ] as const;

  describe('availability', () => {
    it('should reject channel types without the processing', () => {
      const vca = conn.master.vca(1);
      expect(() => vca.gate).toThrow('Gate is not available for channel type "v"');
      expect(() => vca.compressor).toThrow();
      expect(() => conn.master.line(1).deesser).toThrow();
      expect(() => conn.master.aux(1).deesser).toThrow();
      expect(() => conn.master.line(1).digitech).toThrow();
      expect(() => conn.master.input(3).digitech).toThrow('input channels 1 and 2');
      expect(() => conn.master.input(1).graphicEq).toThrow();
      expect(() => conn.master.fx(1).invert$).toThrow();
      expect(() => conn.master.sub(1).setInvert(true)).toThrow();
      expect(() => conn.master.player(1).compressor.autoGain$).not.toThrow();
      expect(() => conn.master.input(1).compressor.setAutoGain(true)).toThrow();
    });

    it('should return the same objects every time', () => {
      const input = conn.master.input(1);
      expect(input.gate).toBe(input.gate);
      expect(input.compressor).toBe(input.compressor);
      expect(input.deesser).toBe(input.deesser);
      expect(input.digitech).toBe(input.digitech);
      expect(conn.master.aux(1).graphicEq).toBe(conn.master.aux(1).graphicEq);
      expect(conn.master.compressor).toBe(conn.master.compressor);
      expect(conn.master.graphicEq).toBe(conn.master.graphicEq);
    });
  });

  describe('gate', () => {
    it('should send the raw value for every channel type', () => {
      const messages = collectMessages(conn);
      channels().forEach(([id, channel]) => {
        messages.length = 0;
        const gate = channel.gate;
        gate.bypass();
        gate.unbypass();
        gate.setThreshold(0.5);
        gate.setAttack(0.5);
        gate.setHold(0.5);
        gate.setRelease(0.5);
        gate.setDepth(0.5);
        expect(messages).toEqual([
          `SETD^${id}.gate.bypass^1`,
          `SETD^${id}.gate.bypass^0`,
          `SETD^${id}.gate.thresh^0.5`,
          `SETD^${id}.gate.attack^0.5`,
          `SETD^${id}.gate.hold^0.5`,
          `SETD^${id}.gate.release^0.5`,
          `SETD^${id}.gate.depth^0.5`,
        ]);
      });
    });

    it('should clamp linear and unit values', () => {
      const gate = conn.master.input(1).gate;
      const messages = collectMessages(conn);
      gate.setThreshold(2);
      gate.setThresholdDB(-Infinity);
      gate.setThresholdDB(20);
      gate.setDepthDB(-100);
      gate.setDepthDB(10);
      gate.setAttackMs(0);
      gate.setAttackMs(1000);
      gate.setHoldMs(5000);
      gate.setReleaseMs(1);
      gate.setRelease(-1);
      expect(messages.map(m => m.split('^')[2])).toEqual([
        '1',
        '0',
        '1',
        '0',
        '1',
        '0',
        '1',
        '1',
        '0',
        '0',
      ]);
    });

    it('should read the factory defaults like the web app shows them', async () => {
      const gate = conn.master.input(1).gate;
      receive('i.0.gate.bypass', 0);
      receive('i.0.gate.thresh', 0);
      receive('i.0.gate.attack', 0);
      receive('i.0.gate.hold', 0.3042441765);
      receive('i.0.gate.release', 0.3150737134);
      receive('i.0.gate.depth', 0);

      expect(await read(gate.bypass$)).toBe(false);
      expect(await read(gate.thresholdDB$)).toBe(-Infinity);
      expect(await read(gate.attackMs$)).toBe(1);
      expect(await read(gate.holdMs$)).toBeCloseTo(50, -1);
      expect(await read(gate.releaseMs$)).toBeCloseTo(120, -1);
      expect(await read(gate.depthDB$)).toBe(-Infinity);
      expect(await read(gate.threshold$)).toBe(0);
    });

    it('should round-trip and change unit values', async () => {
      const gate = conn.master.input(1).gate;
      gate.setThresholdDB(-42);
      gate.setDepthDB(-30);
      gate.setAttackMs(100);
      gate.setHoldMs(500);
      gate.setReleaseMs(300);
      expect(await read(gate.thresholdDB$)).toBe(-42);
      expect(await read(gate.threshold$)).toBe(0.5);
      expect(await read(gate.depthDB$)).toBe(-30);
      expect(await read(gate.attackMs$)).toBe(100);
      expect(await read(gate.holdMs$)).toBe(500);
      expect(await read(gate.releaseMs$)).toBe(300);

      gate.changeThresholdDB(6);
      gate.changeDepthDB(-6);
      gate.changeAttackMs(-50);
      gate.changeHoldMs(100);
      gate.changeReleaseMs(-100);
      expect(await read(gate.thresholdDB$)).toBe(-36);
      expect(await read(gate.depthDB$)).toBe(-36);
      expect(await read(gate.attackMs$)).toBe(50);
      expect(await read(gate.holdMs$)).toBe(600);
      expect(await read(gate.releaseMs$)).toBe(200);
    });

    it('should change from -Infinity starting at the lowest value', async () => {
      const gate = conn.master.input(1).gate;
      receive('i.0.gate.thresh', 0);
      gate.changeThresholdDB(10);
      expect(await read(gate.thresholdDB$)).toBe(-80);
    });

    it('should toggle bypass', async () => {
      const gate = conn.master.input(1).gate;
      gate.unbypass();
      gate.toggleBypass();
      expect(await read(gate.bypass$)).toBe(true);
    });
  });

  describe('compressor', () => {
    it('should send the raw value for every channel type', () => {
      const messages = collectMessages(conn);
      channels().forEach(([id, channel]) => {
        messages.length = 0;
        const comp = channel.compressor;
        comp.bypass();
        comp.unbypass();
        comp.setThreshold(0.5);
        comp.setRatio(0.5);
        comp.setAttack(0.5);
        comp.setRelease(0.5);
        comp.setOutputGain(0.5);
        comp.setSoftKnee(true);
        expect(messages).toEqual([
          `SETD^${id}.dyn.bypass^1`,
          `SETD^${id}.dyn.bypass^0`,
          `SETD^${id}.dyn.threshold^0.5`,
          `SETD^${id}.dyn.ratio^0.5`,
          `SETD^${id}.dyn.attack^0.5`,
          `SETD^${id}.dyn.release^0.5`,
          `SETD^${id}.dyn.outgain^0.5`,
          `SETD^${id}.dyn.softknee^1`,
        ]);
      });
    });

    it('should read the factory defaults like the web app shows them', async () => {
      const comp = conn.master.input(1).compressor;
      receive('i.0.dyn.threshold', 0.875);
      receive('i.0.dyn.ratio', 1);
      receive('i.0.dyn.attack', 0.34375);
      receive('i.0.dyn.release', 0.4887695312);
      receive('i.0.dyn.outgain', 0.3333333333);
      receive('i.0.dyn.softknee', 0);

      expect(await read(comp.thresholdDB$)).toBe(-6);
      expect(await read(comp.ratioToOne$)).toBe(1);
      expect(await read(comp.attackMs$)).toBeCloseTo(30, 0);
      expect(await read(comp.releaseMs$)).toBeCloseTo(500, -1);
      expect(await read(comp.outputGainDB$)).toBe(0);
      expect(await read(comp.softKnee$)).toBe(false);
    });

    it('should convert, clamp and change unit values', async () => {
      const comp = conn.master.input(1).compressor;
      const messages = collectMessages(conn);
      comp.setThresholdDB(-100);
      comp.setRatioToOne(4);
      comp.setRatioToOne(Infinity);
      comp.setRatioToOne(0.5);
      comp.setOutputGainDB(100);
      comp.setAttackMs(1000);
      comp.setReleaseMs(1);
      expect(messages).toEqual([
        'SETD^i.0.dyn.threshold^0',
        'SETD^i.0.dyn.ratio^0.25',
        'SETD^i.0.dyn.ratio^0',
        'SETD^i.0.dyn.ratio^1',
        'SETD^i.0.dyn.outgain^1',
        'SETD^i.0.dyn.attack^1',
        'SETD^i.0.dyn.release^0',
      ]);
      comp.setRatio(0);
      expect(await read(comp.ratioToOne$)).toBe(Infinity);

      comp.setRatioToOne(4);
      comp.changeThresholdDB(20);
      comp.changeRatioToOne(1);
      comp.changeOutputGainDB(-6);
      comp.changeAttackMs(-200);
      comp.changeReleaseMs(90);
      expect(await read(comp.thresholdDB$)).toBe(-70);
      expect(await read(comp.ratioToOne$)).toBe(5);
      expect(await read(comp.outputGainDB$)).toBe(42);
      expect(await read(comp.attackMs$)).toBe(200);
      expect(await read(comp.releaseMs$)).toBe(100);
    });

    it('should toggle bypass and knee', async () => {
      const comp = conn.master.input(1).compressor;
      comp.unbypass();
      comp.setSoftKnee(false);
      comp.toggleBypass();
      comp.toggleSoftKnee();
      expect(await read(comp.bypass$)).toBe(true);
      expect(await read(comp.softKnee$)).toBe(true);
    });

    it('should set auto gain on player channels', async () => {
      const comp = conn.master.player(1).compressor;
      const messages = collectMessages(conn);
      comp.setAutoGain(true);
      expect(messages).toEqual(['SETD^p.0.dyn.autogain^1']);
      expect(await read(comp.autoGain$)).toBe(true);
    });
  });

  describe('master compressor', () => {
    it('should write one side while unlinked and both while linked', async () => {
      const comp = conn.master.compressor;
      receive('m.dyn.linked', 0);
      const messages = collectMessages(conn);
      comp.left.setThreshold(0.5);
      comp.right.setRatio(0.5);
      expect(messages).toEqual(['SETD^m.dyn.l.threshold^0.5', 'SETD^m.dyn.r.ratio^0.5']);

      comp.setLinked(true);
      messages.length = 0;
      comp.left.setThreshold(0.25);
      comp.right.setSoftKnee(true);
      expect(messages).toEqual([
        'SETD^m.dyn.l.threshold^0.25',
        'SETD^m.dyn.r.threshold^0.25',
        'SETD^m.dyn.r.softknee^1',
        'SETD^m.dyn.l.softknee^1',
      ]);
      expect(await read(comp.left.threshold$)).toBe(0.25);
      expect(await read(comp.linked$)).toBe(true);
    });

    it('should bypass the whole compressor', async () => {
      const comp = conn.master.compressor;
      const messages = collectMessages(conn);
      comp.bypass();
      comp.unbypass();
      comp.toggleBypass();
      expect(messages).toEqual([
        'SETD^m.dyn.bypass^1',
        'SETD^m.dyn.bypass^0',
        'SETD^m.dyn.bypass^1',
      ]);
      expect(await read(comp.bypass$)).toBe(true);
    });
  });

  describe('de-esser', () => {
    it('should send and read all parameters', async () => {
      const deesser = conn.master.input(3).deesser;
      const messages = collectMessages(conn);
      deesser.enable();
      deesser.disable();
      deesser.toggleEnabled();
      deesser.setFrequency(0.5);
      deesser.setThreshold(2);
      deesser.setRatioToOne(2.5);
      expect(messages).toEqual([
        'SETD^i.2.deesser.enabled^1',
        'SETD^i.2.deesser.enabled^0',
        'SETD^i.2.deesser.enabled^1',
        'SETD^i.2.deesser.freq^0.5',
        'SETD^i.2.deesser.threshold^1',
        'SETD^i.2.deesser.ratio^0.4',
      ]);
      expect(await read(deesser.enabled$)).toBe(true);
      expect(await read(deesser.ratioToOne$)).toBe(2.5);

      deesser.setFrequencyHz(5000);
      deesser.setThresholdDB(-45);
      expect(await read(deesser.frequencyHz$)).toBe(5000);
      expect(await read(deesser.threshold$)).toBe(0.46875);

      deesser.changeFrequencyHz(20000);
      deesser.changeThresholdDB(-5);
      deesser.changeRatioToOne(1.5);
      expect(await read(deesser.frequencyHz$)).toBe(15000);
      expect(await read(deesser.thresholdDB$)).toBe(-50);
      expect(await read(deesser.ratio$)).toBe(0.25);
    });
  });

  describe('DigiTech', () => {
    it('should send and read all parameters', async () => {
      const digitech = conn.master.input(2).digitech;
      const messages = collectMessages(conn);
      digitech.enable();
      digitech.disable();
      digitech.toggleEnabled();
      digitech.setAmp(32);
      digitech.setCab(6);
      digitech.setGain(2);
      digitech.setLevel(0.5);
      digitech.setTone('bass', 0.25);
      digitech.setTonePercent('mid', 50);
      digitech.setTonePercent('treble', -200);
      expect(messages).toEqual([
        'SETD^i.1.digitech.enabled^1',
        'SETD^i.1.digitech.enabled^0',
        'SETD^i.1.digitech.enabled^1',
        'SETD^i.1.digitech.amp^32',
        'SETD^i.1.digitech.cab^6',
        'SETD^i.1.digitech.gain^1',
        'SETD^i.1.digitech.level^0.5',
        'SETD^i.1.digitech.bass^0.25',
        'SETD^i.1.digitech.mid^0.75',
        'SETD^i.1.digitech.treble^0',
      ]);
      expect(await read(digitech.enabled$)).toBe(true);
      expect(await read(digitech.amp$)).toBe(32);
      expect(await read(digitech.bassPercent$)).toBe(-50);
      expect(() => digitech.setAmp(0.5)).toThrow();
      expect(() => digitech.setCab(-1)).toThrow();
    });
  });

  describe('phase invert', () => {
    it('should set the invert switch of input, line and AUX channels', async () => {
      const messages = collectMessages(conn);
      conn.master.input(1).setInvert(true);
      conn.master.line(1).setInvert(false);
      conn.master.aux(2).setInvert(true);
      conn.master.input(1).toggleInvert();
      conn.master.setInvertL(true);
      conn.master.setInvertR(false);
      expect(messages).toEqual([
        'SETD^i.0.invert^1',
        'SETD^l.0.invert^0',
        'SETD^a.1.invert^1',
        'SETD^i.0.invert^0',
        'SETD^m.l.invert^1',
        'SETD^m.r.invert^0',
      ]);
      expect(await read(conn.master.aux(2).invert$)).toBe(true);
      expect(await read(conn.master.invertL$)).toBe(true);
      expect(await read(conn.master.invertR$)).toBe(false);
    });
  });

  describe('graphic EQ', () => {
    it('should control an AUX output', async () => {
      const geq = conn.master.aux(3).graphicEq;
      const messages = collectMessages(conn);
      geq.bypass();
      geq.unbypass();
      geq.toggleBypass();
      geq.band(1).setGain(0.25);
      geq.band(31).setGainDB(20);
      geq.setHighPass(0.1);
      geq.setLowPass(2);
      expect(messages).toEqual([
        'SETD^a.2.eq.bypass^1',
        'SETD^a.2.eq.bypass^0',
        'SETD^a.2.eq.bypass^1',
        'SETD^a.2.eq.peak.0^0.25',
        'SETD^a.2.eq.peak.30^1',
        'SETD^a.2.eq.hpf^0.1',
        'SETD^a.2.eq.lpf^1',
      ]);
      expect(await read(geq.band(1).gainDB$)).toBe(-7.5);
      geq.band(1).changeGainDB(1.5);
      expect(await read(geq.band(1).gainDB$)).toBe(-6);
      expect(await read(geq.highPass$)).toBe(0.1);
      expect(await read(geq.lowPass$)).toBe(1);
      expect(() => geq.band(0)).toThrow();
      expect(() => geq.band(32)).toThrow();
    });

    it('should write both channels of a stereo-linked AUX', () => {
      receive('a.0.stereoIndex', 0);
      receive('a.1.stereoIndex', 1);
      const messages = collectMessages(conn);
      conn.master.aux(2).graphicEq.band(2).setGain(0.5);
      conn.master.aux(2).gate.setThreshold(0.5);
      expect(messages).toEqual([
        'SETD^a.1.eq.peak.1^0.5',
        'SETD^a.0.eq.peak.1^0.5',
        'SETD^a.1.gate.thresh^0.5',
        'SETD^a.0.gate.thresh^0.5',
      ]);
    });

    it('should control the master curves, linked or not', async () => {
      const geq = conn.master.graphicEq;
      receive('m.eq.linked', 0);
      const messages = collectMessages(conn);
      geq.left.band(1).setGain(0.25);
      geq.right.setHighPass(0.1);
      expect(messages).toEqual(['SETD^m.eq.peak.l.0^0.25', 'SETD^m.eq.hpf.r^0.1']);

      geq.setLinked(true);
      messages.length = 0;
      geq.right.band(2).setGain(0.75);
      geq.left.setLowPass(0.9);
      geq.bypass();
      geq.unbypass();
      geq.toggleBypass();
      expect(messages).toEqual([
        'SETD^m.eq.peak.r.1^0.75',
        'SETD^m.eq.peak.l.1^0.75',
        'SETD^m.eq.lpf.l^0.9',
        'SETD^m.eq.lpf.r^0.9',
        'SETD^m.eq.bypass^1',
        'SETD^m.eq.bypass^0',
        'SETD^m.eq.bypass^1',
      ]);
      expect(await read(geq.linked$)).toBe(true);
      expect(await read(geq.bypass$)).toBe(true);
    });
  });
});
