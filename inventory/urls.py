from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    UserRegistrationView, SupplierViewSet, ProductViewSet,
    StockTransactionViewSet, LowStockAlertViewSet, InventoryReportView
)

router = DefaultRouter()
router.register(r'suppliers', SupplierViewSet, basename='supplier')
router.register(r'products', ProductViewSet, basename='product')
router.register(r'transactions', StockTransactionViewSet, basename='transaction')
router.register(r'alerts', LowStockAlertViewSet, basename='alert')

urlpatterns = [
    path('auth/register/', UserRegistrationView.as_view(), name='register'),
    path('reports/', InventoryReportView.as_view(), name='reports'),
    path('', include(router.urls)),
]
