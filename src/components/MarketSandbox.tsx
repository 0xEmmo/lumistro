"use client";

import { useMemo, useState } from "react";
import styles from "./Bench.module.css";

type Market = {
  id: string;
  category: string;
  title: string;
  yes: number;
  history: number[];
};

const MARKETS: Market[] = [
  { id: "eagles", category: "Sports", title: "Can the Super Eagles keep a clean sheet in their next qualifier?", yes: 61, history: [48, 52, 55, 57, 54, 59, 61] },
  { id: "film", category: "Entertainment", title: "Will a Nigerian film top the weekend conversation?", yes: 57, history: [50, 52, 51, 54, 55, 56, 57] },
  { id: "naira", category: "Economy and Finance", title: "Will the naira finish the month stronger than it started?", yes: 38, history: [44, 42, 41, 40, 39, 37, 38] },
];

const CATEGORIES = ["All", "Sports", "Entertainment", "Economy and Finance"];
const AMOUNTS = [500, 1000, 2500];

export default function MarketSandbox() {
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"hot" | "az">("hot");
  const [activeId, setActiveId] = useState(MARKETS[0].id);
  const [side, setSide] = useState<"yes" | "no">("yes");
  const [amount, setAmount] = useState(1000);
  const [receipt, setReceipt] = useState<string | null>(null);

  const visible = useMemo(() => {
    const filtered = MARKETS.filter((market) => {
      const inCategory = category === "All" || market.category === category;
      const inQuery = market.title.toLowerCase().includes(query.toLowerCase());
      return inCategory && inQuery;
    });
    return filtered.sort((a, b) => (sort === "hot" ? b.yes - a.yes : a.title.localeCompare(b.title)));
  }, [category, query, sort]);

  const active = MARKETS.find((market) => market.id === activeId) ?? MARKETS[0];
  const price = side === "yes" ? active.yes : 100 - active.yes;

  return (
    <div className={styles.market}>
      <header className={styles.appHead}>
        <div>
          <p className={styles.appName}>Market Floor</p>
          <p className={styles.appMeta}>Prototype questions · illustrative · no real trades</p>
        </div>
        <a href="https://opinionmarket-landing.vercel.app" target="_blank" rel="noreferrer" className={styles.appLink}>
          Prototype
        </a>
      </header>

      <div className={styles.chips}>
        {CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            className={category === item ? styles.chipOn : styles.chip}
            onClick={() => setCategory(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className={styles.marketTools}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search the floor"
          aria-label="Search demo markets"
        />
        <button type="button" className={styles.chip} onClick={() => setSort(sort === "hot" ? "az" : "hot")}>
          {sort === "hot" ? "Sort · signal" : "Sort · A–Z"}
        </button>
      </div>

      <div className={styles.marketList}>
        {visible.map((market) => (
          <button
            key={market.id}
            type="button"
            className={market.id === active.id ? styles.marketOn : styles.marketRow}
            onClick={() => {
              setActiveId(market.id);
              setReceipt(null);
            }}
          >
            <span>{market.category}</span>
            <strong>{market.title}</strong>
            <em>Yes {market.yes}%</em>
          </button>
        ))}
      </div>

      <div className={styles.chart} aria-hidden="true">
        {active.history.map((point, i) => (
          <i key={i} style={{ height: `${point}%` }} />
        ))}
      </div>

      <div className={styles.ticket}>
        <p className={styles.ticketTitle}>{active.title}</p>
        <div className={styles.sides}>
          <button type="button" className={side === "yes" ? styles.yesOn : styles.yes} onClick={() => setSide("yes")}>
            Buy Yes · {active.yes}%
          </button>
          <button type="button" className={side === "no" ? styles.noOn : styles.no} onClick={() => setSide("no")}>
            Buy No · {100 - active.yes}%
          </button>
        </div>
        <div className={styles.chips}>
          {AMOUNTS.map((value) => (
            <button
              key={value}
              type="button"
              className={amount === value ? styles.chipOn : styles.chip}
              onClick={() => setAmount(value)}
            >
              NGN {value.toLocaleString("en-NG")}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.find}
          onClick={() =>
            setReceipt(`Demo ticket only: ${side.toUpperCase()} at ${price}% for NGN ${amount.toLocaleString("en-NG")}. Nothing was ordered.`)
          }
        >
          Place demo trade
        </button>
        {receipt && <p className={styles.receipt}>{receipt}</p>}
      </div>
    </div>
  );
}
