"use client";

import React, { createContext, useContext, useState, useEffect, ReactNode } from "react";

export type AppRole = "user" | "guest";

interface GuestContextType {
  role: AppRole;
  setRole: (role: AppRole) => void;
  isGuest: boolean;
  isGuestReady: boolean;
}

const GuestContext = createContext<GuestContextType | undefined>(undefined);

export function GuestProvider({ children }: { children: ReactNode }) {
  const [role, setRoleState] = useState<AppRole>("user");
  const [isGuestReady, setIsGuestReady] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("ceamis_role") as AppRole | null;
    if (saved === "guest" || saved === "user") setRoleState(saved);
    setIsGuestReady(true);
  }, []);

  const setRole = (r: AppRole) => {
    setRoleState(r);
    localStorage.setItem("ceamis_role", r);
  };

  return (
    <GuestContext.Provider value={{ role, setRole, isGuest: role === "guest", isGuestReady }}>
      {children}
    </GuestContext.Provider>
  );
}

export function useGuest() {
  const ctx = useContext(GuestContext);
  if (!ctx) throw new Error("useGuest must be used within GuestProvider");
  return ctx;
}
