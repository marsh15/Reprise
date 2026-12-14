const stopwords = new Set(`a about above after again against all am an and are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself let's me more most mustn't my myself no nor not of off on once only or other ought our ours ourselves out over own same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who who's whom why why's with won't would wouldn't you you'd you'll you're you've your yours yourself yourselves
ask asked said say answer answers tell told remember discussed discuss talked talk chat conversation conversations still correct true accurate valid changed change changes anything any previously previous recommend recommended recommendations time thing first shorter simply rephrase please updates news outdated
sunday monday tuesday wednesday thursday friday saturday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec today yesterday last week weeks day days month months morning afternoon earlier since ago st nd rd th`.split(/\s+/));

// Words are Unicode letter/digit runs that keep inner apostrophes, so "don't" stays one stopword instead of
// leaking "don", and "café" stays whole (the FTS tokenizer folds its accent when it searches).
const word = /[\p{L}\p{M}\p{N}_]+(?:'[\p{L}\p{M}\p{N}_]+)*/gu;
export function topicTerms(text: string): string[] {
  const words = text.normalize('NFC').replace(/[’‘]/g, "'").match(word) ?? [];
  return [...new Set(words.map(token => token.replace(/'s$/i, '')).filter(token => !stopwords.has(token.toLowerCase()) && !/^\d+(st|nd|rd|th)?$/i.test(token)
    && (token.length >= 3 || /^[A-Z]{2}$/.test(token))).map(token => token.toLowerCase()))].slice(0, 8);
}
export function ftsQuery(terms: string[]): string { return terms.map(term => `"${term.replaceAll('"', '')}"`).join(' OR '); }
