import FaucetPanel from "@/components/FaucetPanel";
import NotDeployed from "@/components/NotDeployed";
import { isDeployed } from "@/lib/config";

export default function Faucet() {
  return (
    <div className="faucet">
      <div className="faucet-hero">
        <span className="faucet-logo" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <path d="M12 3c3.5 4.4 6 7.6 6 11a6 6 0 0 1-12 0c0-3.4 2.5-6.6 6-11z" fill="#fff" />
          </svg>
        </span>
        <h1>
          Get test <span className="accent">bUSD</span>
        </h1>
        <p className="small">Claim test tokens to fund auction intents. Test bUSD has no real-world value.</p>
      </div>
      {isDeployed ? <FaucetPanel /> : <NotDeployed />}
    </div>
  );
}
