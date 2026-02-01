# Kalshi Alpha Generation - Project Notes

## Critical Lessons Learned

### Weather Market Bug (Feb 1, 2026) - COST: $6.90

**What happened:** Bet NO on "NYC high temp 24-25°F" when forecast was 24°F. Lost $6.90.

**The mistake:** The probability calculation was flawed. When the forecast (24°F) falls INSIDE the bin (24-25°F), that bin should be the MOST LIKELY outcome, not bet against.

**Wrong logic:**
```
Forecast: 24°F
Bin: 24-25°F
Calculated: 19% probability → BUY NO
```

**Correct logic:**
```
Forecast: 24°F
Bin: 24-25°F (contains forecast!)
Should be: 40-60% probability → DO NOT BET NO
```

**Fix required in `src/data/weather.ts`:**
- If forecast falls within the bin range, that bin should have HIGH probability
- Only bet NO on bins that are 2+ degrees away from forecast
- Add sanity check: NEVER bet against the bin containing the forecast point

---

## Trading Rules

1. **Edge threshold:** Only trade when edge > 15%
2. **Weather markets:**
   - Use weather.gov API directly (free)
   - NEVER bet against the bin containing the forecast temperature
   - Only bet on bins 2+ degrees away from forecast
3. **Sports markets:** Require GPT research with web search
4. **Position sizing:** Max 10% of bankroll per trade
5. **Always verify:** Before placing bets, sanity check the recommendation

---

## Known Issues

- [ ] Weather probability calculation bug - bins containing forecast should be favored
- [ ] Need better validation before executing trades

---

## API Costs

| Source | Cost |
|--------|------|
| Weather (weather.gov) | FREE |
| Sports research (GPT-5 nano + web) | ~$0.02/market |
| Cached research | FREE |

---

## Project Structure

```
src/
├── agents/
│   ├── analyst.ts      # Trade recommendations
│   ├── researcher.ts   # Market research (GPT + web search)
│   └── scanner.ts      # Find tradable markets
├── data/
│   ├── weather.ts      # Direct weather.gov API (NEEDS FIX)
│   └── cache.ts        # Research caching
├── kalshi/
│   ├── client.ts       # Kalshi API wrapper
│   └── types.ts        # TypeScript types
└── index.ts            # CLI entry point
```
