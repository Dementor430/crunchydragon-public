import {describe, expect, it} from 'vitest';
import {
  normaliseTitle,
  similarityRatio,
  titleRelatedness,
} from '../src/match/title_similarity';

describe('normaliseTitle', () => {
  it('drops apostrophes, punctuation, case and accents', () => {
    expect(normaliseTitle('So I’m a Spider, So What?')).toBe(
      'so im a spider so what',
    );
    expect(normaliseTitle('SPY×FAMILY')).toBe('spy family');
    expect(normaliseTitle('Die Tagebücher der Apothekerin')).toBe(
      'die tagebucher der apothekerin',
    );
  });
});

describe('similarityRatio', () => {
  it('matches the Ratcliff/Obershelp ratio of the Python prototype', () => {
    expect(similarityRatio('abcd', 'bcde')).toBeCloseTo(0.75, 10);
    expect(similarityRatio('spy x family', 'spy family')).toBeCloseTo(
      20 / 22,
      10,
    );
    expect(similarityRatio('same', 'same')).toBe(1);
    expect(similarityRatio('abc', 'xyz')).toBe(0);
  });
});

describe('titleRelatedness', () => {
  it('scores a later season that contains the series name above the threshold', () => {
    expect(
      titleRelatedness(['Dr. STONE'], ['Dr. STONE: NEW WORLD Part 2']),
    ).toBe(0.9);
  });

  it('scores an identical title higher than a title that only contains the name', () => {
    expect(titleRelatedness(['Horimiya'], ['Horimiya'])).toBe(1);
    expect(titleRelatedness(['Horimiya'], ['Horimiya: piece'])).toBe(0.9);
  });

  it('does not trust containment of a very short name', () => {
    expect(titleRelatedness(['Dororo'], ['Dororo to Hyakkimaru'])).toBe(0.9);
    expect(titleRelatedness(['K'], ['K: Return of Kings'])).toBeLessThan(0.8);
  });

  it('requires whole words for containment', () => {
    expect(
      titleRelatedness(['Monster'], ['Monsters Inc Extra Long']),
    ).toBeLessThan(0.8);
  });

  it('keeps unrelated titles below the threshold', () => {
    expect(
      titleRelatedness(['The Apothecary Diaries'], ['Maomao no Hitorigoto']),
    ).toBeLessThan(0.8);
  });
});
