from rest_framework import serializers
from django.contrib.auth.models import User
from .models import Supplier, Product, StockTransaction, LowStockAlert

class UserRegistrationSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=6, style={'input_type': 'password'})
    
    class Meta:
        model = User
        fields = ('username', 'email', 'password')
        extra_kwargs = {
            'email': {'required': True, 'allow_blank': False}
        }

    def validate_email(self, value):
        if User.objects.filter(email=value).exists():
            raise serializers.ValidationError("A user with this email already exists.")
        return value

    def create(self, validated_data):
        user = User.objects.create_user(
            username=validated_data['username'],
            email=validated_data['email'],
            password=validated_data['password']
        )
        return user

class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = '__all__'

class ProductSerializer(serializers.ModelSerializer):
    supplier = SupplierSerializer(read_only=True)
    supplier_id = serializers.PrimaryKeyRelatedField(
        queryset=Supplier.objects.all(),
        write_only=True,
        source='supplier'
    )

    class Meta:
        model = Product
        fields = ('id', 'name', 'sku', 'description', 'price', 'quantity', 'minimum_stock_level', 'supplier', 'supplier_id', 'created_at')
        read_only_fields = ('quantity', 'created_at')

class StockTransactionSerializer(serializers.ModelSerializer):
    performed_by_username = serializers.CharField(source='performed_by.username', read_only=True)
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)

    class Meta:
        model = StockTransaction
        fields = ('id', 'product', 'product_name', 'product_sku', 'transaction_type', 'quantity', 'performed_by', 'performed_by_username', 'notes', 'timestamp')
        read_only_fields = ('performed_by', 'timestamp')

    def validate(self, attrs):
        product = attrs.get('product')
        transaction_type = attrs.get('transaction_type')
        quantity = attrs.get('quantity')

        if quantity <= 0:
            raise serializers.ValidationError({"quantity": "Quantity must be a positive integer."})

        if transaction_type == 'OUT':
            # Check available stock
            if product.quantity < quantity:
                raise serializers.ValidationError({
                    "quantity": f"Insufficient stock. Available: {product.quantity}, Requested: {quantity}."
                })
        return attrs

class LowStockAlertSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    product_sku = serializers.CharField(source='product.sku', read_only=True)
    supplier_email = serializers.CharField(source='product.supplier.contact_email', read_only=True)

    class Meta:
        model = LowStockAlert
        fields = ('id', 'product', 'product_name', 'product_sku', 'threshold', 'current_quantity', 'status', 'supplier_email', 'created_at')
        read_only_fields = ('created_at',)
