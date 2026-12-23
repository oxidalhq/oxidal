// SPDX-FileCopyrightText: 2026 Richard Sentino
// SPDX-License-Identifier: AGPL-3.0-only
// Keep this notice when copying or adapting this file. See LICENSE and THIRD_PARTY.md for reuse terms.

/** Countries with radio rules in the Linux wireless-regdb 2026.09.03. */
const CODES =
  'AD AE AF AI AL AM AN AR AS AT AU AW AZ BA BB BD BE BF BG BH BL BM BN BO BR BS BT BW BY BZ CA CF CH CI CL CN CO CR CU CX CY CZ DE DK DM DO DZ EC EE EG ES ET FI FM FO FR GB GD GE GF GH GI GL GP GR GT GU GY HK HN HR HT HU ID IE IL IM IN IR IS IT JM JO JP KE KH KN KP KR KW KY KZ LB LC LI LK LS LT LU LV MA MC MD ME MF MH MK MN MO MP MQ MR MT MU MV MW MX MY NA NG NI NL NO NP NZ OM PA PE PF PG PH PK PL PM PR PT PW PY QA RE RO RS RU RW SA SE SG SI SK SM SN SR SV SX SY TC TD TG TH TN TR TT TW TZ UA UG US UY UZ VA VC VE VI VN VU WF WS YE YT ZA ZW'.split(
    ' ',
  );

const names = new Intl.DisplayNames(['en'], { type: 'region' });

/** Every country the device can use, by name. The code can be typed too. */
export const COUNTRIES = CODES.filter((code) => code !== 'AN')
  .map((code) => ({
    value: code,
    label: names.of(code) ?? code,
    caption: code,
  }))
  .sort((a, b) => a.label.localeCompare(b.label, 'en'));

/** A first guess from the browser's language, such as en-AU. The player
 * checks it. */
export function likelyCountry(
  language: string,
  current?: string,
): string | null {
  const known = (code?: string) =>
    COUNTRIES.some(({ value }) => value === code) ? code! : null;
  let region: string | undefined;
  try {
    region = new Intl.Locale(language).region;
  } catch {
    // An unreadable language gives no guess.
  }
  return known(region) ?? known(current);
}
