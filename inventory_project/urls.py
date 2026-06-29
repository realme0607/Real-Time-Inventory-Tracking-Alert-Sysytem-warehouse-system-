"""
URL configuration for inventory_project project.
"""
from django.contrib import admin
from django.urls import path, include
from rest_framework_simplejwt.views import (
    TokenObtainPairView,
    TokenRefreshView,
)

from inventory.views import api_root_landing_view

urlpatterns = [
    path('', api_root_landing_view, name='api_root_landing'),
    path('admin/', admin.site.urls),
    # JWT authentication endpoints
    path('api/token/', TokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('api/token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    # Inventory app API endpoints
    path('api/', include('inventory.urls')),
]
