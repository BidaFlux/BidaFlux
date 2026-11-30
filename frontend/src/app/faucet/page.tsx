import FaucetPanel from "@/components/FaucetPanel";
import NotDeployed from "@/components/NotDeployed";
import { isDeployed } from "@/lib/config";

export default function Faucet() {
  return (
    <div className="faucet">
      <div className="faucet-hero">
        <h1>
          Get test <span className="accent">bUSD</span>
        </h1>
        <p className="small">Claim test tokens to fund auction intents. Test bUSD has no real-world value.</p>
      </div>
      {isDeployed ? <FaucetPanel /> : <NotDeployed />}
    </div>
  );
}
