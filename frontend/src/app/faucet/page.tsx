import FaucetPanel from "@/components/FaucetPanel";
import NotDeployed from "@/components/NotDeployed";
import { isDeployed } from "@/lib/config";

export default function Faucet() {
  return (
    <>
      <h1>Faucet</h1>
      <p className="small">
        Free test bUSD for bidding. bUSD is a testnet token with no value. You can claim once every 24 hours on each chain, so plan
        your bids with what you have.
      </p>
      {isDeployed ? <FaucetPanel /> : <NotDeployed />}
    </>
  );
}
