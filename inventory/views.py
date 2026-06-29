from rest_framework import viewsets, mixins, status, permissions
from rest_framework.views import APIView
from rest_framework.response import Response
from django.contrib.auth.models import User
from django.db.models import Sum, F, ExpressionWrapper, DecimalField
from django.utils.decorators import method_decorator
from django.views.decorators.cache import cache_page
from .models import Supplier, Product, StockTransaction, LowStockAlert
from .serializers import (
    UserRegistrationSerializer, SupplierSerializer, ProductSerializer,
    StockTransactionSerializer, LowStockAlertSerializer
)

class UserRegistrationView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = UserRegistrationSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.save()
            return Response({
                "message": "User registered successfully.",
                "user": {
                    "username": user.username,
                    "email": user.email
                }
            }, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

class SupplierViewSet(viewsets.ModelViewSet):
    queryset = Supplier.objects.all().order_by('-created_at')
    serializer_class = SupplierSerializer
    permission_classes = [permissions.IsAuthenticated]

class ProductViewSet(viewsets.ModelViewSet):
    serializer_class = ProductSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        # Optimize queries by selecting related supplier and prefetching transactions
        queryset = Product.objects.select_related('supplier').prefetch_related('transactions').order_by('name')
        
        # Filtering
        supplier_id = self.request.query_params.get('supplier')
        if supplier_id:
            queryset = queryset.filter(supplier_id=supplier_id)
            
        low_stock = self.request.query_params.get('low_stock')
        if low_stock and low_stock.lower() == 'true':
            queryset = queryset.filter(quantity__lt=F('minimum_stock_level'))
            
        sku = self.request.query_params.get('sku')
        if sku:
            queryset = queryset.filter(sku__iexact=sku)
            
        return queryset

class StockTransactionViewSet(mixins.CreateModelMixin,
                              mixins.ListModelMixin,
                              mixins.RetrieveModelMixin,
                              viewsets.GenericViewSet):
    """
    ViewSet to list and create Stock Transactions.
    Updating or deleting transactions is disabled to preserve audit integrity.
    """
    serializer_class = StockTransactionSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        # Optimize queries by prefetching user and selecting related product
        return StockTransaction.objects.select_related('product', 'performed_by').order_by('-timestamp')

    def perform_create(self, serializer):
        # Automatically associate the logged-in user with the transaction
        serializer.save(performed_by=self.request.user)

class LowStockAlertViewSet(mixins.ListModelMixin,
                           mixins.UpdateModelMixin,
                           mixins.RetrieveModelMixin,
                           viewsets.GenericViewSet):
    """
    ViewSet to view and resolve low-stock alerts.
    """
    queryset = LowStockAlert.objects.select_related('product', 'product__supplier').order_by('-created_at')
    serializer_class = LowStockAlertSerializer
    permission_classes = [permissions.IsAuthenticated]

    def update(self, request, *args, **kwargs):
        # Allow updating the status of an alert (e.g. marking as RESOLVED)
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(serializer.data)

class InventoryReportView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        total_products = Product.objects.count()
        
        # Calculate total stock count and total value of stock in warehouse
        totals = Product.objects.aggregate(
            total_qty=Sum('quantity'),
            total_value=Sum(ExpressionWrapper(F('quantity') * F('price'), output_field=DecimalField()))
        )
        
        # Get count of items that are currently under minimum stock level
        low_stock_count = Product.objects.filter(quantity__lt=F('minimum_stock_level')).count()
        
        # Get transaction counts
        total_in_transactions = StockTransaction.objects.filter(transaction_type='IN').count()
        total_out_transactions = StockTransaction.objects.filter(transaction_type='OUT').count()

        # Cache this overview data for quick access, but keep it low (e.g. 30 seconds) for real-time accuracy
        report_data = {
            "summary": {
                "total_products": total_products,
                "total_stock_quantity": totals.get('total_qty') or 0,
                "total_inventory_value": totals.get('total_value') or 0.00,
                "low_stock_products_count": low_stock_count,
                "transactions": {
                    "total_in": total_in_transactions,
                    "total_out": total_out_transactions
                }
            },
            "recent_alerts": LowStockAlertSerializer(
                LowStockAlert.objects.select_related('product', 'product__supplier').order_by('-created_at')[:5], 
                many=True
            ).data
        }
        return Response(report_data, status=status.HTTP_200_OK)


from django.shortcuts import render

def api_root_landing_view(request):
    return render(request, 'inventory/index.html')

