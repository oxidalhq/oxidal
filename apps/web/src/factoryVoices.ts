// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/**
 * Factory amp voices. A voice is Oxidal's own name for a sound; it points at the
 * TONE3000 tone and model a player downloads on first use. Only numeric ids are
 * stored here, with Oxidal's own description of the sound: titles, creators,
 * licences and sizes are read live from TONE3000 when the player installs a
 * tone. No capture payload and no provider title ships with Oxidal.
 * @see docs/factory-collection.md
 */

type FactoryGain =
  'clean' | 'crunch' | 'lead' | 'high' | 'modern' | 'bass' | 'drive' | 'ir';

/** One suggested capture: a TONE3000 tone and one of its A2 models. A showcase
 * voice may leave the model open: the player picks it from the tone's A2 models
 * when the tone is installed, because model ids are only known to the provider. */
export type VoiceCapture = { tone: number; model?: number };

/** The A2 size a voice is built for. One A2 file packs both sizes, so a voice
 * lists the tiers the showcase builds it at. */
type VoiceTier = 'a2-lite' | 'a2-full';

export type FactoryVoice = {
  /** Plain description of the sound, never an artist, song or product name. */
  character: string;
  gain: FactoryGain;
  /** Never set: provider titles carry brand and person names, so labels use
   * `character`. Kept so callers that prefer a title fall back to it. */
  title?: undefined;
  /** 'ir' voices are cabinet or space IRs; they never count as a capture. */
  kind?: 'capture' | 'ir';
  /** A 'head' capture has no cabinet: a recipe that uses one follows it with a
   * cabinet impulse. Other captures include their cabinet. */
  form?: 'head';
  /** A2 tiers the showcase builds this voice at; absent for older voices. */
  tiers?: readonly VoiceTier[];
  /** Ordered suggestions; the first is downloaded, the rest are alternatives. */
  captures: VoiceCapture[];
};

const voiceData = {
  // Older recipes use these roles. Each now has a concrete first-use download.
  clean: {
    character: 'Open, bell-like American combo clean',
    gain: 'clean',
    captures: [{ tone: 19, model: 379727 }],
  },
  crunch: {
    character: 'Raw, dynamic fifty-watt stack crunch',
    gain: 'crunch',
    captures: [{ tone: 65578, model: 418470 }],
  },
  heavy: {
    character: 'Scooped, heavy, wide high-gain rhythm',
    gain: 'high',
    captures: [{ tone: 87866, model: 742072 }],
  },
  bass: {
    character: 'Warm, round vintage bass stack with a tight low end',
    gain: 'bass',
    captures: [{ tone: 55, model: 420126 }],
  },
  // Cleans.
  'blackface-clean': {
    tiers: ['a2-lite', 'a2-full'],
    character: 'Open, bell-like American combo clean',
    gain: 'clean',
    captures: [{ tone: 19, model: 379727 }],
  },
  'studio-clean': {
    character: 'Bright, tight modern clean with headroom',
    gain: 'clean',
    captures: [{ tone: 104093, model: 858617 }],
  },
  'chime-clean': {
    character: 'Glassy clean with a firm low end',
    gain: 'clean',
    captures: [{ tone: 46269, model: 569128 }],
  },
  // Classic crunch and lead.
  'plexi-crunch': {
    tiers: ['a2-lite', 'a2-full'],
    character: 'Raw, dynamic fifty-watt stack crunch',
    gain: 'crunch',
    captures: [{ tone: 65578, model: 418470 }],
  },
  'jcm-crunch': {
    character: 'Edge-of-breakup master-volume stack crunch',
    gain: 'crunch',
    captures: [{ tone: 44209, model: 567066 }],
  },
  'jcm-lead': {
    character: 'Saturated master-volume stack for rhythm and lead',
    gain: 'lead',
    captures: [
      { tone: 44209, model: 567067 },
      { tone: 44209, model: 567061 },
    ],
  },
  'mark-crunch': {
    character: 'Tight, thick boutique crunch',
    gain: 'crunch',
    captures: [{ tone: 62659, model: 575999 }],
  },
  'mark-lead': {
    character: 'Compressed, singing lead with a tight low end',
    gain: 'lead',
    captures: [{ tone: 62659, model: 576006 }],
  },
  'slo-crunch': {
    tiers: ['a2-lite', 'a2-full'],
    character: 'Dense, articulate crunch',
    gain: 'crunch',
    captures: [{ tone: 46269, model: 569132 }],
  },
  'slo-lead': {
    character: 'Smooth, creamy lead',
    gain: 'lead',
    captures: [{ tone: 46269, model: 569130 }],
  },
  // High gain and modern.
  'hotrod-high': {
    character: 'Fast, aggressive high-gain stack',
    gain: 'high',
    captures: [
      { tone: 76505, model: 689926 },
      { tone: 76505, model: 668482 },
    ],
  },
  'rectifier-high': {
    character: 'Scooped, heavy, wide high-gain rhythm',
    gain: 'high',
    captures: [
      { tone: 87866, model: 742072 },
      { tone: 87866, model: 742074 },
    ],
  },
  'modern-dark': {
    character: 'Modern high gain with a dark top end',
    gain: 'modern',
    captures: [{ tone: 105859, model: 869525 }],
  },
  'modern-bright': {
    character: 'Modern high gain with cutting top end',
    gain: 'modern',
    captures: [{ tone: 105859, model: 869614 }],
  },
  'modern-scooped': {
    character: 'Modern high gain with scooped mids for tight low-tuned rhythm',
    gain: 'modern',
    captures: [{ tone: 105859, model: 869621 }],
  },
  'modern-tight': {
    character: 'Modern high gain with the low end pulled out',
    gain: 'modern',
    captures: [
      { tone: 105859, model: 869866 },
      { tone: 105859, model: 869915 },
    ],
  },
  // Bass.
  'bass-vintage': {
    character: 'Warm, round vintage bass stack with a tight low end',
    gain: 'bass',
    captures: [{ tone: 55, model: 420126 }],
  },
  'bass-grit': {
    character: 'Gritty, driven bass for rock and heavy parts',
    gain: 'bass',
    captures: [{ tone: 6371, model: 402188 }],
  },
  // TONE3000 showcase: amps and full rigs.
  'jc-clean': {
    character: 'Flat, fast solid-state clean for muted sixteenths',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 10912, model: 379740 }],
  },
  'two-rock-clean': {
    character: 'Wide, glassy boutique clean with deep headroom',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 104093, model: 858617 }],
  },
  'ac30-chime': {
    character: 'Chiming, jangly top boost combo at the edge of breakup',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 82521, model: 707786 }],
  },
  'match-brave': {
    character: 'Shimmering class-A-style combo for pop and ambient',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 80592, model: 694257 }],
  },
  'super-reverb-77': {
    character: 'Open four-by-ten clean that takes a pedal well',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 19, model: 379727 }],
  },
  'super-reverb-65': {
    character: 'Clean that barks when played hard',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 88775, model: 748130 }],
  },
  'tweed-crunch': {
    character: 'Raw, dynamic small-combo breakup',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 90842, model: 763337 }],
  },
  'bluesbreaker-crunch': {
    character: 'Thick, vocal combo crunch',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 77706, model: 677999 }],
  },
  'dumble-ods': {
    form: 'head',
    character: 'Smooth, singing overdrive amp with a round low end',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 30435, model: 493923 }],
  },
  'jcm800-v30': {
    character: 'Hard-rock rhythm amp with its own cabinet',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 87735, model: 741409 }],
  },
  'friedman-be100': {
    character: 'Hot-rodded British stack with tight, modern gain',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 41359, model: 566686 }],
  },
  'peavey-5150-rig': {
    character: 'Aggressive, saturated high-gain rig with its own cabinet',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 32868, model: 418392 }],
  },
  'stealth-5150-rig': {
    character: 'Saturated red-channel sound for modern metal rhythm',
    gain: 'modern',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 84864, model: 721061 }],
  },
  'rectifier-2025': {
    form: 'head',
    character: 'Scooped wall-of-sound head that needs a cabinet IR',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45026, model: 382707 }],
  },
  'badlander-head': {
    form: 'head',
    character: 'Tight, percussive low-tuned head that needs a cabinet IR',
    gain: 'modern',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6298 }],
  },
  'vh4-high': {
    character: 'Tight, mid-forward high gain for progressive riffs',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 89509, model: 754186 }],
  },
  'polytone-jazz': {
    character: 'Warm, round solid-state combo for jazz chords',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 56824, model: 384022 }],
  },
  'svt-head': {
    form: 'head',
    character: 'Round tube bass head that needs a cabinet IR',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 84925, model: 721412 }],
  },
  'darkglass-rig': {
    character: 'Modern driven bass with a tight, clear low end',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 27697, model: 418277 }],
  },
  // TONE3000 showcase: pedal captures, counted as captures.
  'drive-ts9': {
    character: 'Mid-pushed overdrive that tightens and thickens an amp',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 86314, model: 733130 }],
  },
  'drive-centaur': {
    character: 'Clean boost and light overdrive that adds bark to a combo',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 79454, model: 688261 }],
  },
  'drive-kot': {
    character: 'Transparent, amp-like overdrive that sings',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 87219, model: 738624 }],
  },
  'drive-sd1': {
    character: 'Tight, mid-forward boost for rhythm and solos',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 87914, model: 742712 }],
  },
  'drive-fortin': {
    character: 'Tight boost that keeps low-tuned rhythm focused',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 88644, model: 747449 }],
  },
  'drive-sansamp': {
    character: 'Gritty bass driver DI for a tube amp',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 31010, model: 685384 }],
  },
  'drive-morning-glory': {
    character: 'Light, open overdrive for snappy twang',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 75764, model: 664329 }],
  },
  // Refreshed collection: one capture per character, from the TONE3000 review.
  'jc-warm': {
    form: 'head',
    character: 'Round, soft solid-state clean, warmer than a flat clean',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 127, model: 420123 }],
  },
  'jc-glass': {
    form: 'head',
    character: 'Bright, glassy solid-state clean made for chorus and delay',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 90182, model: 758596 }],
  },
  'twin-clean': {
    character: 'Huge, bright two-by-twelve clean with deep headroom',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 43620, model: 382265 }],
  },
  'twin-65': {
    character: 'Chiming, spring-friendly clean with a fat low midrange',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 89797, model: 756222 }],
  },
  'deluxe-clean': {
    character: 'Small-combo clean that breaks up when you dig in',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 51649, model: 383455 }],
  },
  'pro-reverb': {
    character: 'Warm, rounded clean with a firm low end and a soft top',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 55360, model: 383837 }],
  },
  'deluxe-boost': {
    character:
      'Small combo with a boost in front: thick, singing edge of breakup',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 43185, model: 383854 }],
  },
  'tone-king': {
    character: 'Smooth, sweet boutique combo at the edge of breakup',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 101934, model: 844452 }],
  },
  'matchless-clean': {
    character: 'Round, chimey class-A clean with a woody midrange',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 112165, model: 911264 }],
  },
  'matchless-drive': {
    character: 'Class-A combo pushed into rich, woody crunch',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 112165, model: 911466 }],
  },
  'matchless-ef86': {
    character:
      'Sparkling single-pentode-style edge of breakup with a big midrange',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 110434, model: 914439 }],
  },
  'steel-clean': {
    form: 'head',
    character: 'Clear, open clean with long, singing sustain',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 29285, model: 380306 }],
  },
  'steel-drive': {
    form: 'head',
    character: 'Smooth, sustaining overdrive that blooms with pick attack',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 29285, model: 380307 }],
  },
  'steel-lead': {
    form: 'head',
    character: 'Creamy, compressed lead with a liquid top end',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 29285, model: 380308 }],
  },
  badcat: {
    form: 'head',
    character: 'Chimey, dynamic boutique class-A combo',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 30122, model: 564679 }],
  },
  'prs-archon': {
    form: 'head',
    character: 'Tight fifty-watt crunch with a clear, forward midrange',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 30381, model: 566020 }],
  },
  'ac30-1965': {
    character: 'Early top-boost combo with bell-like highs and quick breakup',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 66682, model: 553991 }],
  },
  'ac30-fawn': {
    character: 'Early combo with a hollow, ringing midrange and a gentle top',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 53601, model: 383682 }],
  },
  'ac50-mk1': {
    character: 'Big, loud early head: jangle on top and a firm low end',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 66547, model: 476289 }],
  },
  'ac30-pad': {
    character:
      'Chiming, open class-A clean with a rounded top, made for pads and swells',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 70408, model: 580053 }],
  },
  'twin-wash': {
    form: 'head',
    character: 'Big, spacious clean with deep headroom, made for reverb washes',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 88227, model: 888429 }],
  },
  'deluxe-open': {
    form: 'head',
    character: 'Warm, open small-combo clean with a soft top',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6289, model: 413039 }],
  },
  ac15: {
    form: 'head',
    character:
      'Small class-A combo with quick, gritty breakup and a jangly top',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 1080, model: 413327 }],
  },
  'ac30-detail': {
    form: 'head',
    character: 'Detailed, dynamic combo with a rich, clear top end',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 31267, model: 494185 }],
  },
  'ac30-warm': {
    character: 'Rounder, warmer combo with a smooth, creamy top end',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 2696, model: 413061 }],
  },
  'jtm45-crunch': {
    character: 'Warm, woolly early-stack crunch that cleans up with the guitar',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 76417, model: 667990 }],
  },
  'jtm45-fat': {
    form: 'head',
    character: 'Fat, thick early stack with a loose, bouncy low end',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 33505, model: 494437 }],
  },
  'jtm45-100': {
    character: 'Loud, thick one-hundred-watt early stack',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 56237, model: 383962 }],
  },
  'plexi-major': {
    character: 'Huge, raw, bright stack for open-chord rock and singing lead',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 51310, model: 383442 }],
  },
  'plexi-super': {
    character: 'Hot, brash, bright stack from the late 1960s',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 72145, model: 597702 }],
  },
  'plexi-slp-crunch': {
    character: 'Loose, dynamic three-quarter-volume crunch with a lively top',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 26459, model: 379811 }],
  },
  'plexi-slp-boost': {
    character: 'The same stack pushed into thick, saturated lead',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 26459, model: 379813 }],
  },
  'bja-low': {
    form: 'head',
    character: 'Sparkling clean-to-light-breakup stack at low volume',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 76884, model: 670785 }],
  },
  'bja-high': {
    form: 'head',
    character: 'Hot, creamy stack at high volume with long sustain',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 76884, model: 670790 }],
  },
  hiwatt: {
    form: 'head',
    character:
      'Tight, clear, loud head with a stiff low end and a lot of headroom',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6233, model: 418901 }],
  },
  'orange-combo': {
    character: 'Thick, woolly, mid-heavy combo with a vintage growl',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 18, model: 379726 }],
  },
  'jcm-2203': {
    form: 'head',
    character: 'Classic 1980s master-volume stack: tight, brash rhythm',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 1071, model: 418194 }],
  },
  'jmp-2203-drive': {
    character: 'Hotter 1970s master-volume stack driven hard for lead',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 98643, model: 823552 }],
  },
  'jcm-2204': {
    form: 'head',
    character:
      'Mid-forward fifty-watt master-volume stack with a punchy low end',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 93752, model: 785274 }],
  },
  'jmp-modded': {
    form: 'head',
    character: 'Modified fifty-watt stack with extra gain and a tight bottom',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 79252, model: 687210 }],
  },
  'jcm-bite': {
    form: 'head',
    character: 'Aggressive, mid-forward stack with a tight, biting low end',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 1869, model: 413229 }],
  },
  'yjm-lead': {
    character: 'Boosted, singing lead stack with a smooth top',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 29310, model: 889195 }],
  },
  'friedman-plexi': {
    character: 'Hot-rodded early-stack crunch, tight and open',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 97502, model: 815147 }],
  },
  'friedman-high': {
    character: 'Hot-rodded high gain with a bright, cutting cabinet',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 97502, model: 826048 }],
  },
  'mark-iic': {
    form: 'head',
    character:
      'Thick, compressed, singing lead from the 1980s with a tight low end',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 41228, model: 381913 }],
  },
  'mark-iv': {
    character:
      'Tight, articulate lead with a smooth sustain and a scooped rhythm',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6405, model: 412993 }],
  },
  'jp-2c': {
    form: 'head',
    character: 'Tight, articulate rhythm with a searing, vocal lead',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 1686, model: 418171 }],
  },
  'slo-drive': {
    character: 'Dense, creamy, cutting lead stack',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 108393, model: 885158 }],
  },
  'slo-ltd': {
    form: 'head',
    character: 'Dense, cutting high-gain stack with a tight low end',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 46654, model: 418437 }],
  },
  'rockman-clean': {
    character: 'Glassy, compressed 1980s direct-recording clean',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 30352, model: 413450 }],
  },
  'rockman-edge': {
    character: 'Chimey, compressed 1980s direct-recording edge of breakup',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 30352, model: 413456 }],
  },
  'rockman-dist': {
    character: 'Smooth, compressed 1980s direct-recording lead',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 30352, model: 413454 }],
  },
  synergy: {
    form: 'head',
    character: 'Modular-style preamp head: dark, tight and focused gain',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 26843, model: 418244 }],
  },
  'randall-satan': {
    character: 'Bright, aggressive, extreme-metal bite',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 87919, model: 742801 }],
  },
  '5150-early': {
    form: 'head',
    character: 'Raw, mid-forward high gain from the early 1990s',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 2282, model: 419339 }],
  },
  '6505-tight': {
    form: 'head',
    character: 'Tight, articulate high gain with a very controlled low end',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 2014, model: 419788 }],
  },
  '5150-iii-50': {
    character: 'Modern fifty-watt high-gain rig with a close-miked cabinet',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 107382, model: 879336 }],
  },
  '5150-iii-100': {
    character: 'Modern one-hundred-watt head with a big, clean low end',
    gain: 'modern',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 107847, model: 881757 }],
  },
  '6505-gains': {
    form: 'head',
    character:
      'Scooped and mid-forward high gain in steps from clean to brutal',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 29230 }],
  },
  '6505-pack': {
    form: 'head',
    character: 'Boosted and unboosted high gain with clean and crunch channels',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 70977 }],
  },
  'dual-rec-g': {
    character: 'Scooped, saturated high-gain stack with a close-miked cabinet',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 79103, model: 686161 }],
  },
  'dual-rec-rig': {
    character: 'Full rig with a modern, scooped voicing',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 69206 }],
  },
  'dual-rec-boost': {
    character: 'Red-channel gain with a tight boost: massive but focused',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 106343 }],
  },
  'diezel-crunch': {
    form: 'head',
    character: 'Open, dynamic European crunch with a tight low end',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 53749, model: 383702 }],
  },
  'diezel-rhythm': {
    form: 'head',
    character: 'Tight, mid-forward European high-gain rhythm',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 53749, model: 383703 }],
  },
  'diezel-lead': {
    form: 'head',
    character: 'The same high-gain channel boosted for sustaining lead',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 53749, model: 383701 }],
  },
  'engl-ironball': {
    form: 'head',
    character: 'Tight, aggressive European high gain with a hard edge',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 30522, model: 418374 }],
  },
  'engl-lead': {
    character: 'Fat European high-gain lead with the cabinet blended in',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 101889, model: 844153 }],
  },
  'engl-crunch': {
    character: 'European crunch with the cabinet blended in',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 101889, model: 844154 }],
  },
  uberschall: {
    form: 'head',
    character: 'Massive, saturated, subsonic wall for low tunings',
    gain: 'modern',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 79751, model: 694991 }],
  },
  'uberschall-ultra': {
    character: 'Ultra-high-gain version: dense, cutting and huge',
    gain: 'modern',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 69300, model: 567170 }],
  },
  'orange-terror': {
    form: 'head',
    character: 'Thick, fuzzy, stoner-style British gain',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 1836, model: 413313 }],
  },
  'orange-dark': {
    form: 'head',
    character: 'Dark, huge, heavy head with a thick midrange',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 102232, model: 845988 }],
  },
  'orange-rockerverb': {
    form: 'head',
    character: 'Thick, powerful, mid-heavy gain for doom and hard rock',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 89001, model: 753673 }],
  },
  'fortin-cali': {
    form: 'head',
    character: 'Tight, percussive high gain with a very focused low end',
    gain: 'modern',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 91627, model: 769251 }],
  },
  'tremonti-mt': {
    character:
      'Tight, aggressive modern gain with crisp top end and scooped lows',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 38592, model: 566399 }],
  },
  'metalcore-heaven': {
    character: 'Hyper-tight, modern rhythm for fast palm-muting',
    gain: 'modern',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 66349, model: 428234 }],
  },
  'cutting-nineties': {
    character: 'Cutting, scooped, sharp-edged 1990s metal rhythm',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 49185, model: 383325 }],
  },
  'doom-obliterator': {
    character: 'Obliterating, sub-heavy doom distortion box',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 44395, model: 421326 }],
  },
  'doom-molten': {
    character: 'Molten, fuzzed, sustaining doom lead box',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 44395, model: 421325 }],
  },
  'doom-cavern': {
    character: 'Hazy, cavernous, dark doom distortion box',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 44395, model: 421324 }],
  },
  'doom-darkstone': {
    character: 'Dark, low-gain doom crunch box',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 44395, model: 421323 }],
  },
  'svt-classic': {
    character: 'Warm, round tube bass with real depth',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 28202, model: 379985 }],
  },
  'svt-clean': {
    form: 'head',
    character: 'Clean, round tube bass head with a big, even low end',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45809, model: 382790 }],
  },
  'svt-pushed': {
    form: 'head',
    character: 'Tube bass head pushed to a warm, thick overdrive',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45809, model: 382792 }],
  },
  'svt-dirty': {
    form: 'head',
    character: 'Tube bass head in full growl',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45809, model: 382799 }],
  },
  'svt-hairy': {
    form: 'head',
    character: 'Bright, gritty bass drive with a clear top end',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45809, model: 382793 }],
  },
  'svt-shred': {
    form: 'head',
    character: 'Tube bass head with a modern, shredded distortion',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45809, model: 382797 }],
  },
  'treble-booster': {
    character:
      'Germanium treble booster that thins the low end and pushes the top of a stack, set full up',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45843, model: 421426 }],
  },
  'dual-rec-crunch': {
    character:
      'Thick, crunchy orange-channel high-gain stack with a big low end, for alternative-rock walls',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 79103, model: 682769 }],
  },
  'ac30-edge': {
    character:
      'Bright, chiming class-A top-boost clean that just starts to break up, made for echoes',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 70408, model: 578863 }],
  },
  'twin-65-warm': {
    character:
      'Warm, round American two-by-twelve clean with deep headroom, made for jazz chords',
    gain: 'clean',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 89797, model: 756221 }],
  },
  'laney-ti100': {
    character:
      'Dark, thick British stack drive with a fuzz-like edge, made for slow riffs',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 83324, model: 712847 }],
  },
  'bja-super-lead': {
    character:
      'Loud, crunchy hundred-watt British stack with its cabinet, made for fast power chords',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 78832, model: 691704 }],
  },
  'mzero-high': {
    character: 'Thick, singing medium-to-high gain stack with a tight low end',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 24642, model: 379789 }],
  },
  '5150-sneap': {
    character: 'Tight, cutting high-gain rig set for fast, melodic riffs',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 36626, model: 420872 }],
  },
  'wylde-od': {
    character: 'Thick mid-boost overdrive that tightens a hot stack',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 36357, model: 420841 }],
  },
  'svt-3': {
    form: 'head',
    character: 'Round, even tube bass head with a smooth top',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 46019, model: 382825 }],
  },
  'svt-4-pro': {
    form: 'head',
    character: 'Tight, powerful tube bass head with a modern low end',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6629, model: 418668 }],
  },
  v4b: {
    form: 'head',
    character: 'Loud, punchy 1970s bass head with a firm midrange',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 68106, model: 542917 }],
  },
  b15: {
    character: 'Soft, deep, flip-top vintage studio bass',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 26828, model: 379842 }],
  },
  portaflex: {
    character: 'Fat, warm, overdriven vintage bass with a dark top',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 68193, model: 543207 }],
  },
  'eden-flat': {
    form: 'head',
    character: 'Flat, even, clear bass head that stays out of the way',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 39392, model: 413534 }],
  },
  'eden-bright': {
    form: 'head',
    character: 'Full-gain bass head with a bright, forward character',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 39392, model: 413535 }],
  },
  'hartke-clank': {
    character: 'Bright, articulate bass with aluminium-cone clank and growl',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 5867, model: 413494 }],
  },
  'gk-bright': {
    form: 'head',
    character: 'Bright, aggressive solid-state bass for rock and punk',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 2694 }],
  },
  'mesa-bass-clean': {
    character: 'Clean, tight metal-bass channel with a big low end',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 75731, model: 664187 }],
  },
  'mesa-bass-drive': {
    character: 'Overdriven metal-bass channel with a hard attack',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 75731, model: 664184 }],
  },
  'dg-alpha': {
    character: 'Modern bass distortion with a tight, clear low end',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 27697, model: 418278 }],
  },
  'dg-omega': {
    character: 'Modern bass fuzz with a thick, snarling top',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 27697, model: 418277 }],
  },
  b7k: {
    character: 'Modern bass preamp with a clear, scooped growl',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 27698 }],
  },
  'metal-bass-driver': {
    form: 'head',
    character: 'Bass driver into a high-gain head: tight, clanky and heavy',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 5278, model: 419118 }],
  },
  'metal-bass-b7k': {
    form: 'head',
    character: 'Distorted bass with a modern, hollow growl',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 5278, model: 419116 }],
  },
  'bass-super-vintage': {
    character: 'Dusty, deep vintage bass rig with a soft attack',
    gain: 'bass',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 45143 }],
  },
  'drive-ocd': {
    character: 'Open, dynamic overdrive that pushes an amp without changing it',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 1821, model: 419906 }],
  },
  'drive-bondi': {
    character: 'Dense, hot-rodded distortion pedal with a tight low end',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 88025, model: 743164 }],
  },
  'drive-blues': {
    character: 'Loose, amp-like overdrive for blues and rock',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 1729 }],
  },
  'fuzz-muff': {
    character: 'Thick, sustaining fuzz with a smooth top',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 61106, model: 385057 }],
  },
  'fuzz-factory': {
    character:
      'Gated, spitting, unstable fuzz that reacts to the guitar volume',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 68604, model: 542687 }],
  },
  'drive-glass': {
    character: 'Transparent, glassy overdrive for edge-of-breakup',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 2805, model: 419188 }],
  },
  'twin-srv': {
    character:
      'Huge, sparkling two-by-twelve with a beefy low end that stays clear when pushed',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 94685, model: 798023 }],
  },
  'thrash-tight': {
    form: 'head',
    character: 'Tight, scooped, hard-attack rhythm for fast palm-muted thrash',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6405, model: 412993 }],
  },
  'prog-rhythm': {
    form: 'head',
    character: 'Tight, articulate rhythm with a smooth top for odd-meter riffs',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6405, model: 412994 }],
  },
  'fat-rhythm': {
    character: 'Fat, thick rhythm with a tight low end and a creamy top',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 6405, model: 412992 }],
  },
  'ds1-drive': {
    character: 'Hard, bright distortion pedal with a tight low end, high gain',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 38560, model: 381656 }],
  },
  'hm2-buzz': {
    character: 'Buzzing, sawtooth distortion box with full level and tone',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 50489, model: 427082 }],
  },
  'fuzz-face-si': {
    character:
      'Spitting, woolly two-transistor fuzz that cleans up with the guitar volume',
    gain: 'drive',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 29347, model: 426126 }],
  },
  '5150-green': {
    character: 'Punchy, tight crunch channel with a clear attack',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 84864, model: 721059 }],
  },
  '5150-blue': {
    character: 'Open, dynamic crunch channel that cleans up with the guitar',
    gain: 'crunch',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 84864, model: 721060 }],
  },
  '5150-red': {
    character: 'Saturated, high-gain lead channel with a lot of sustain',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 84864, model: 721061 }],
  },
  fireball: {
    form: 'head',
    character: 'Tight, aggressive high-gain head with a hard, focused attack',
    gain: 'high',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 35287, model: 381261 }],
  },
  'holy-diver-stack': {
    character:
      'Hard-driven British stack with its cabinet, voiced for 1980s heavy metal riffs',
    gain: 'lead',
    tiers: ['a2-lite', 'a2-full'],
    captures: [{ tone: 5129, model: 445602 }],
  },
  // TONE3000 showcase: cabinet IRs. They do not count as captures.
  'ir-deluxe': {
    character: 'One-by-twelve combo cabinet impulse',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 27465, model: 220918 }],
  },
  'ir-mesa-os': {
    character: 'Oversized four-by-twelve metal cabinet impulse',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 84863, model: 721117 }],
  },
  'ir-ampeg-810': {
    character: 'Eight-by-ten bass cabinet impulse',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 1708, model: 80911 }],
  },
  'ir-marshall-v30': {
    character:
      'Classic four-by-twelve with thirty-watt speakers: thick and forward',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 2129, model: 76952 }],
  },
  'ir-orange-v30': {
    character: 'Deep, tight four-by-twelve with a big low midrange',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 90730, model: 762692 }],
  },
  'ir-greenback': {
    character: 'Vintage four-by-twelve with a warm, rounded top end',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 45022, model: 239238 }],
  },
  'ir-vox': {
    character: 'Open two-by-twelve with chime and a woody low midrange',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 27468, model: 106590 }],
  },
  'ir-twin': {
    character: 'Open, bright two-by-twelve with deep lows',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 33532, model: 156872 }],
  },
  'ir-jc': {
    character: 'Open, bright solid-state combo cabinet with a wide top',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 74560, model: 652907 }],
  },
  'ir-fane': {
    character: 'Open, wide-range four-by-twelve with a bright, hi-fi top',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 62037, model: 363508 }],
  },
  'ir-jcm900': {
    character: 'Punchy, cutting four-by-twelve with a hard midrange',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 90295, model: 759308 }],
  },
  'ir-recto-heavy': {
    character: 'Dense, heavy four-by-twelve with a huge low end',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 44078, model: 230477 }],
  },
  'ir-brutal': {
    character: 'Dark, brutal four-by-twelve voiced for downtuned metal',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 24648, model: 97149 }],
  },
  'ir-mesa-st': {
    character:
      'Tight, aggressive straight four-by-twelve with a focused midrange',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 79857, model: 762812 }],
  },
  'ir-marshall-g12': {
    character: 'Vintage-voiced four-by-twelve with a rounded, woody midrange',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 51086, model: 284315 }],
  },
  'ir-engl-v30': {
    character: 'Tight, focused four-by-twelve with a firm low end',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 103626, model: 854979 }],
  },
  'ir-bassman-2x15': {
    character: 'Deep, round two-by-fifteen bass cabinet',
    gain: 'ir',
    kind: 'ir',
    captures: [{ tone: 60274, model: 352845 }],
  },
} as const satisfies Record<string, FactoryVoice>;

export type FactoryVoiceId = keyof typeof voiceData;

/** Widened to `FactoryVoice` so `capture.model` is `number | undefined`. */
export const factoryVoices: Record<FactoryVoiceId, FactoryVoice> = voiceData;

export const factoryVoiceIds = Object.keys(factoryVoices) as FactoryVoiceId[];

export function isFactoryVoice(id: string): id is FactoryVoiceId {
  return Object.hasOwn(factoryVoices, id);
}

/** The capture a "Download" tap fetches first. */
export function primaryCapture(id: FactoryVoiceId): VoiceCapture {
  return factoryVoices[id].captures[0]!;
}
