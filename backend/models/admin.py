import datetime
import json

from sqlalchemy import Column, DateTime, Integer, String, Text

from backend.models.job import Base


class AppSetting(Base):
    """Global QA governance settings, one row per key (value stored as JSON)."""
    __tablename__ = "app_settings"

    key = Column(String(100), primary_key=True)
    value_json = Column(Text, nullable=False)
    updated_at = Column(DateTime, default=datetime.datetime.utcnow, onupdate=datetime.datetime.utcnow)
    updated_by = Column(String(255), nullable=True)

    @property
    def value(self):
        return json.loads(self.value_json)


class AuditLog(Base):
    """Security and activity trail for admin actions."""
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, autoincrement=True)
    timestamp = Column(DateTime, default=datetime.datetime.utcnow, index=True)
    user_id = Column(String(64), nullable=True)
    user_label = Column(String(255), nullable=True)
    action = Column(String(100), nullable=False)
    target = Column(String(500), nullable=True)
    ip_address = Column(String(64), nullable=True)
    status = Column(String(50), default="SUCCESS")
    details = Column(Text, nullable=True)

    def to_dict(self):
        return {
            "id": f"log-{self.id}",
            "timestamp": self.timestamp.strftime("%Y-%m-%d %H:%M:%S") if self.timestamp else None,
            "user": self.user_label or self.user_id or "unknown",
            "action": self.action,
            "target": self.target,
            "ip_address": self.ip_address,
            "status": self.status,
            "details": self.details,
        }


class AppUser(Base):
    """RBAC registry of people who use the QA suite (roles are enforced by the API)."""
    __tablename__ = "app_users"

    id = Column(String(64), primary_key=True)
    name = Column(String(255), nullable=True)
    email = Column(String(255), unique=True, index=True, nullable=False)
    role = Column(String(50), default="BI Developer")
    tenant = Column(String(255), nullable=True)
    status = Column(String(30), default="Active")
    last_login = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.datetime.utcnow)

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name or self.email,
            "email": self.email,
            "role": self.role,
            "tenant": self.tenant or "",
            "status": self.status,
            "last_login": self.last_login.strftime("%Y-%m-%d %H:%M UTC") if self.last_login else "Never",
            "permissions": ROLE_PERMISSIONS.get(self.role, ["execute_qa", "view_reports"]),
        }


ADMIN_ROLES = {"Super Admin", "Admin"}

ROLE_PERMISSIONS = {
    "Super Admin": ["all", "manage_users", "manage_rules", "purge_storage", "execute_qa"],
    "Admin": ["manage_users", "manage_rules", "purge_storage", "execute_qa"],
    "QA Lead": ["manage_rules", "execute_qa", "export_reports"],
    "BI Developer": ["execute_qa", "view_reports"],
    "Executive Viewer": ["view_reports", "export_pdf"],
}
