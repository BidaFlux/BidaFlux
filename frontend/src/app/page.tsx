import AuctionList from "@/components/AuctionList";
import AuctionsHero from "@/components/AuctionsHero";
import NotDeployed from "@/components/NotDeployed";
import { isDeployed } from "@/lib/config";

export default function Home() {
  return isDeployed ? (
    <AuctionList />
  ) : (
    <>
      <AuctionsHero />
      <NotDeployed />
    </>
  );
}
