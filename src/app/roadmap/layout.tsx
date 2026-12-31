import SignedInLayout from "@/components/shared/SignedInLayout";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <SignedInLayout>{children}</SignedInLayout>;
}
