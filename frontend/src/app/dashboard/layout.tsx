"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Sidebar from "@/components/layout/Sidebar";
import Navbar from "@/components/layout/Navbar";
import FloatingChatWidget from "@/components/layout/FloatingChatWidget";
import { TransactionProvider } from "@/context/TransactionContext";
import { UserProvider, useUser } from "@/context/UserContext";
import { GuestProvider, useGuest } from "@/context/GuestContext";
import { onboardingApi } from "@/lib/api";
import { shouldRedirectFromDashboard } from "@/lib/authGuard";

function OnboardingGuard({ children }: { children: React.ReactNode }) {
  const { userData, isLoadingUser } = useUser();
  const { isGuest, isGuestReady } = useGuest();
  const router = useRouter();

  const needsAuthRedirect = shouldRedirectFromDashboard({
    isGuest,
    isGuestReady,
    isLoadingUser,
    userId: userData.id,
  });

  useEffect(() => {
    if (needsAuthRedirect) {
      router.replace("/auth");
      return;
    }
    if (!isGuestReady || isLoadingUser || isGuest) return;
    
    if (userData.id) {
      const checkOnboardingDate = async () => {
        try {
          const data = await onboardingApi.get(userData.id);
          if (data && data.completed_at) {
            const completedDate = new Date(data.completed_at);
            const now = new Date();
            
            // Paksa pembaruan jika bulan atau tahun berbeda (per 1 bulan)
            if (completedDate.getMonth() !== now.getMonth() || completedDate.getFullYear() !== now.getFullYear()) {
              router.push("/onboarding");
            }
          } else {
            if (!userData.onboardingCompleted) {
              router.push("/onboarding");
            }
          }
        } catch (e) {
          console.error("Failed to check onboarding date:", e);
        }
      };
      
      checkOnboardingDate();
    }
  }, [needsAuthRedirect, userData.id, isLoadingUser, isGuest, isGuestReady, router, userData.onboardingCompleted]);

  if (needsAuthRedirect) {
    return null;
  }

  return <>{children}</>;
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth > 768) {
      setIsSidebarOpen(true);
    }
  }, []);

  return (
    <GuestProvider>
      <UserProvider>
        <TransactionProvider>
          <OnboardingGuard>
            <div className={`dashboard-layout ${isSidebarOpen ? "" : "dashboard-layout--collapsed"}`}>
              <Sidebar isOpen={isSidebarOpen} />
              <div className="dashboard-content">
                <Navbar toggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)} isOpen={isSidebarOpen} />
                <main className="dashboard-main">{children}</main>
              </div>
              <FloatingChatWidget />
            </div>
          </OnboardingGuard>
        </TransactionProvider>
      </UserProvider>
    </GuestProvider>
  );
}
