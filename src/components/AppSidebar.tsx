import {
  BarChart3,
  Bot,
  BrainCircuit,
  GraduationCap,
  LogOut,
  Bell,
  CreditCard,
  Globe,
  Settings,
  Users,
  CircleHelp,
  Monitor,
  Percent,
} from "lucide-react";
import { NavLink } from "@/components/NavLink";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";

const mainMenuItems = [
  { title: "Markup", url: "/markup", icon: Percent },
  { title: "Admin", url: "/admin", icon: Settings },
  { title: "Estatísticas IAs", url: "/estatisticas", icon: BarChart3 },
  { title: "Experts", url: "/experts", icon: Bot },
  { title: "Clientes", url: "/clientes", icon: Users },
  { title: "Webhooks", url: "/webhooks", icon: CircleHelp },
  { title: "Mercados", url: "/mercados", icon: Globe },
  { title: "Gerenciar Academia", url: "/academia", icon: GraduationCap },
  { title: "Criador de Estratégias", url: "/", icon: BrainCircuit },
];

const bottomMenuItems = [
  { title: "Itens de Suporte", url: "/suporte", icon: Monitor },
  { title: "Gerenciar Planos", url: "/planos", icon: CreditCard },
  { title: "Notificações", url: "/notificacoes", icon: Bell },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const { signOut } = useAuth();

  const isActive = (url: string) => {
    if (url === "/") return location.pathname === "/";
    return location.pathname.startsWith(url);
  };

  return (
    <Sidebar collapsible="icon" className="border-r-0">
      <div className="px-6 py-6">
        {!collapsed && (
          <span className="text-xl font-semibold tracking-widest text-foreground">
            ZENIX
          </span>
        )}
        {collapsed && (
          <span className="text-xl font-semibold text-foreground">Z</span>
        )}
      </div>

      <SidebarContent className="flex flex-col justify-between flex-1">
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {mainMenuItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(item.url)}
                    className={
                      isActive(item.url)
                        ? "bg-sidebar-accent text-sidebar-accent-foreground rounded-lg"
                        : "text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg"
                    }
                  >
                    <NavLink to={item.url} end={item.url === "/"}>
                      <item.icon className="h-4 w-4" />
                      {!collapsed && <span>{item.title}</span>}
                    </NavLink>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          {bottomMenuItems.map((item) => (
            <SidebarMenuItem key={item.title}>
              <SidebarMenuButton
                asChild
                className="text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg"
              >
                <NavLink to={item.url}>
                  <item.icon className="h-4 w-4" />
                  {!collapsed && <span>{item.title}</span>}
                </NavLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          <SidebarMenuItem>
            <SidebarMenuButton
              className="text-muted-foreground hover:text-foreground hover:bg-secondary rounded-lg cursor-pointer"
              onClick={() => signOut()}
            >
              <LogOut className="h-4 w-4" />
              {!collapsed && <span>Sair</span>}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
